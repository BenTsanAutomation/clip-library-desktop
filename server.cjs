#!/usr/bin/env node
/**
 * Clip Library — Web Server (replaces Electron IPC for hosted deployment)
 * Serves the Vite-built static assets + JSON API on a single port.
 * Data persisted in DATA_DIR/clip-library-db.json (default: ./data/)
 */
const http = require('node:http')
const fs = require('node:fs/promises')
const path = require('node:path')
const { URL } = require('node:url')

// Load env from ~/.openclaw/workspace/.dev.vars if present
try {
  const envFile = require('node:fs').readFileSync(
    path.join(require('node:os').homedir(), '.openclaw', 'workspace', '.dev.vars'), 'utf8'
  )
  for (const line of envFile.split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim()
  }
} catch {}

const PORT = parseInt(process.env.CLIP_PORT || '8095', 10)
const DATA_DIR = process.env.CLIP_DATA_DIR || path.join(__dirname, 'data')
const DIST_DIR = path.join(__dirname, 'dist')

const DEFAULT_DATA = {
  libraries: [
    {
      id: 'lib-inspiration',
      name: 'Inspiration Vault',
      description: 'Save hooks, edits, and references worth reusing.',
      visibility: 'private',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  items: [
    {
      id: 'item-demo-youtube',
      libraryId: 'lib-inspiration',
      sourceUrl: 'https://www.youtube.com/shorts/aqz-KE-bpKQ',
      canonicalUrl: 'https://www.youtube.com/shorts/aqz-KE-bpKQ',
      sourcePlatform: 'youtube',
      title: 'Demo Short — cinematic hook reference',
      captionText: 'Fast-paced hook with strong first 2 seconds and clear CTA.',
      creatorName: 'Demo Creator',
      creatorHandle: '@demo',
      thumbnailUrl: '',
      contentType: 'short',
      primaryCategory: 'marketing',
      summary: 'A short-form marketing reference focused on a fast opening hook.',
      classificationConfidence: 0.81,
      tags: ['hooks', 'marketing', 'short-form', 'cta'],
      processingStatus: 'ready',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      metadataJson: { extractionMethod: 'seed' },
    },
  ],
}

// ── DB helpers ──────────────────────────────────────────────────────────────
function dbPath() { return path.join(DATA_DIR, 'clip-library-db.json') }

async function ensureDb() {
  await fs.mkdir(DATA_DIR, { recursive: true })
  try { await fs.access(dbPath()) } catch {
    await fs.writeFile(dbPath(), JSON.stringify(DEFAULT_DATA, null, 2), 'utf8')
  }
}

async function readDb() {
  await ensureDb()
  return JSON.parse(await fs.readFile(dbPath(), 'utf8'))
}

async function writeDb(data) {
  await fs.writeFile(dbPath(), JSON.stringify(data, null, 2), 'utf8')
}

// ── URL / classification logic ─────────────────────────────────────────────
function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') }

function normalizeUrl(input) {
  const url = new URL(input.trim())
  const host = url.hostname.replace(/^www\./, '')
  let sourcePlatform = 'other', contentType = 'video'

  if (host.includes('youtube.com') || host === 'youtu.be') {
    sourcePlatform = 'youtube'
    contentType = url.pathname.includes('/shorts/') ? 'short' : 'video'
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0]
      url.hostname = 'www.youtube.com'; url.pathname = '/watch'; url.search = `?v=${id}`; contentType = 'video'
    }
    if (url.pathname.includes('/watch')) { const id = url.searchParams.get('v'); if (id) url.search = `?v=${id}` }
    if (url.pathname.includes('/shorts/')) { const id = url.pathname.split('/').filter(Boolean)[1]; url.pathname = `/shorts/${id}`; url.search = '' }
  } else if (host.includes('instagram.com')) {
    sourcePlatform = 'instagram'
    const parts = url.pathname.split('/').filter(Boolean)
    contentType = (parts[0] === 'reels' || parts[0] === 'reel') ? 'reel' : 'post'
    url.pathname = `/${parts.slice(0, 2).join('/')}/`; url.search = ''
  } else if (host.includes('tiktok.com') || host === 'vm.tiktok.com') {
    sourcePlatform = 'tiktok'
    contentType = 'short'
    // Clean TikTok URLs: keep just the video path
    if (url.pathname.includes('/video/')) {
      const vidId = url.pathname.match(/\/video\/(\d+)/)?.[1]
      if (vidId) { url.search = ''; }
    }
  } else if (host.includes('facebook.com') || host.includes('fb.watch')) {
    sourcePlatform = 'facebook'
    const fbPath = url.pathname.toLowerCase()
    if (fbPath.includes('/photo') || url.searchParams.has('fbid')) {
      contentType = 'carousel'
    } else if (fbPath.includes('/reel') || host === 'fb.watch') {
      contentType = 'reel'
    } else if (fbPath.includes('/video')) {
      contentType = 'video'
    } else {
      contentType = 'post'
    }
    // Clean FB URLs — strip tracking params
    for (const p of ['mibextid', 'rdid', 'share_url', '__tn__', '__cft__']) {
      url.searchParams.delete(p)
    }
    url.hash = ''
  }
  return { canonicalUrl: url.toString(), sourcePlatform, contentType }
}

function extractHashtags(text) {
  return Array.from(new Set((text.match(/#[a-z0-9-_]+/gi) || []).map(t => t.slice(1).toLowerCase())))
}

function inferCategory(text, sourcePlatform) {
  const lower = text.toLowerCase()
  const rules = [
    { category: 'marketing', words: ['hook','cta','ads','ugc','marketing','copywriting','conversion'] },
    { category: 'business', words: ['startup','founder','sales','growth','business','client'] },
    { category: 'tech', words: ['ai','software','app','tech','automation','saas'] },
    { category: 'design', words: ['design','motion','edit','color','cinematic','visual'] },
    { category: 'finance', words: ['finance','investing','money','crypto','defi'] },
    { category: 'fitness', words: ['workout','gym','fitness','cardio','protein'] },
    { category: 'education', words: ['tutorial','lesson','guide','explained','how to'] },
    { category: 'travel', words: ['travel','hotel','destination','flight','beach'] },
    { category: 'food', words: ['recipe','food','meal','restaurant','cooking'] },
  ]
  for (const r of rules) { if (r.words.some(w => lower.includes(w))) return r.category }
  return sourcePlatform === 'youtube' ? 'education' : 'other'
}

function classifyItem({ title = '', captionText = '', sourcePlatform = 'other', contentType = 'video' }) {
  const combined = `${title} ${captionText}`.trim(), lower = combined.toLowerCase()
  const tagSet = new Set(extractHashtags(combined))
  const kwMap = { hook:'hooks', ad:'ads', ads:'ads', ugc:'ugc', story:'storytelling', storytelling:'storytelling',
    edit:'editing', editing:'editing', tutorial:'tutorial', guide:'tutorial', ai:'ai', automation:'automation',
    saas:'saas', founder:'founder', crypto:'crypto', fitness:'fitness', travel:'travel', recipe:'recipe',
    cinematic:'cinematic', design:'design' }
  Object.entries(kwMap).forEach(([k, v]) => { if (lower.includes(k)) tagSet.add(v) })
  tagSet.add(sourcePlatform)
  if (contentType === 'carousel') tagSet.add('carousel')
  else tagSet.add((contentType === 'reel' || contentType === 'short') ? 'short-form' : 'long-form')
  const primaryCategory = inferCategory(combined, sourcePlatform)
  if (primaryCategory !== 'other') tagSet.add(primaryCategory)
  const summary = combined ? `${combined.slice(0, 130)}${combined.length > 130 ? '…' : ''}` : `Saved ${sourcePlatform} ${contentType} ready for manual enrichment.`
  const tags = Array.from(tagSet).filter(Boolean).slice(0, 8)
  const confidence = Math.min(0.95, 0.42 + tags.length * 0.06)
  return { primaryCategory, tags, summary, classificationConfidence: Number(confidence.toFixed(2)) }
}

function safeJsonParse(t) { try { return JSON.parse(t) } catch { return null } }
function stripHtml(h) { return h.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim() }
function extractMeta(html, prop) {
  const pats = [
    new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${prop}["']`, 'i'),
  ]
  for (const p of pats) { const m = html.match(p); if (m?.[1]) return decodeHtmlEntities(m[1]) }
  return ''
}

function decodeHtmlEntities(str) {
  return str.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#x27;/g,"'").replace(/&#39;/g,"'").replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#(\d+);/g,(_,d)=>String.fromCodePoint(+d))
}

async function fetchMetadata(sourceUrl, sourcePlatform) {
  try {
    if (sourcePlatform === 'youtube') {
      const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(sourceUrl)}&format=json`)
      if (r.ok) {
        const d = await r.json()
        return { title: d.title||'', creatorName: d.author_name||'', creatorHandle: d.author_name ? `@${slugify(d.author_name)}` : '', thumbnailUrl: d.thumbnail_url||'', captionText: '', extractionMethod: 'youtube-oembed' }
      }
    }
    const r = await fetch(sourceUrl, { headers: { 'user-agent': 'Mozilla/5.0 ClipLibraryMVP/0.1' } })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const html = await r.text()
    const ldMatches = Array.from(html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))
    let ld = null; for (const m of ldMatches) { ld = safeJsonParse(m[1].trim()); if (ld) break }
    const text = stripHtml(html)
    return {
      title: (Array.isArray(ld) ? ld[0]?.headline : ld?.headline) || extractMeta(html,'og:title') || extractMeta(html,'twitter:title') || '',
      captionText: (Array.isArray(ld) ? ld[0]?.description : ld?.description) || extractMeta(html,'og:description') || extractMeta(html,'twitter:description') || text.slice(0,280),
      creatorName: (Array.isArray(ld) ? ld[0]?.author?.name : ld?.author?.name) || extractMeta(html,'og:site_name') || '',
      creatorHandle: '', thumbnailUrl: (Array.isArray(ld) ? ld[0]?.thumbnailUrl : ld?.thumbnailUrl) || extractMeta(html,'og:image') || '',
      extractionMethod: 'open-graph',
    }
  } catch (e) {
    return { title:'', captionText:'', creatorName:'', creatorHandle:'', thumbnailUrl:'', extractionMethod:'fallback', extractionError: e.message }
  }
}

// ── YouTube transcript extraction ──────────────────────────────────────────
function extractYouTubeId(url) {
  try {
    const u = new URL(url)
    if (u.pathname.includes('/shorts/')) {
      const parts = u.pathname.split('/').filter(Boolean)
      const idx = parts.indexOf('shorts')
      return idx !== -1 ? parts[idx + 1] : null
    }
    if (u.searchParams.has('v')) return u.searchParams.get('v')
    if (u.hostname === 'youtu.be' || u.hostname === 'www.youtu.be') {
      return u.pathname.split('/').filter(Boolean)[0] || null
    }
  } catch { return null }
  return null
}

// Fetch YouTube transcript using the InnerTube API directly (no npm package needed)
async function fetchYouTubeTranscript(videoId) {
  try {
    const INNERTUBE_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false'
    const UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)'
    const body = {
      context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38' } },
      videoId,
    }

    const r = await fetch(INNERTUBE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    })
    if (!r.ok) return ''

    const data = await r.json()
    const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks
    if (!Array.isArray(tracks) || !tracks.length) return ''

    // Prefer English, fall back to first track
    const track = tracks.find(t => t.languageCode === 'en') || tracks[0]
    if (!track?.baseUrl) return ''

    const xmlRes = await fetch(track.baseUrl, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(10000),
    })
    if (!xmlRes.ok) return ''

    const xml = await xmlRes.text()
    // Parse <text> or <p> tags and decode entities
    const decode = s => s
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
      .replace(/<[^>]+>/g, '')

    const matches = [...xml.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    if (matches.length) return matches.map(m => decode(m[1])).join(' ').slice(0, 3000)

    // Newer XML format with <p> tags
    const pMatches = [...xml.matchAll(/<p\s[^>]*>([\s\S]*?)<\/p>/g)]
    if (pMatches.length) return pMatches.map(m => decode(m[1])).join(' ').slice(0, 3000)

    return ''
  } catch (e) {
    console.warn('[clip-library] transcript fetch failed:', e.message)
    return ''
  }
}

// ── Video transcription via yt-dlp + Groq Whisper ──────────────────────────
const { execFile } = require('node:child_process')
const os = require('node:os')

function execAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 120000, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} failed: ${err.message}\n${stderr}`))
      else resolve(stdout)
    })
  })
}

async function transcribeVideo(sourceUrl, sourcePlatform) {
  const groqKey = process.env.GROQ_API_KEY
  if (!groqKey) {
    console.warn('[clip-library] GROQ_API_KEY not set, skipping video transcription')
    return ''
  }

  const tmpDir = path.join(os.tmpdir(), `clip-lib-${Date.now()}`)
  await fs.mkdir(tmpDir, { recursive: true })
  const videoPath = path.join(tmpDir, 'video.mp4')
  const audioPath = path.join(tmpDir, 'audio.mp3')

  try {
    // 1. Download video with yt-dlp
    console.log(`[clip-library] downloading video: ${sourceUrl}`)
    await execAsync('yt-dlp', [
      '-f', 'worst[ext=mp4]/worst',  // smallest quality — we only need audio
      '--no-playlist',
      '--max-filesize', '50M',
      '-o', videoPath,
      sourceUrl,
    ])

    // 2. Extract audio with ffmpeg (mono, 16kHz, 64k bitrate — tiny file)
    console.log('[clip-library] extracting audio')
    await execAsync('ffmpeg', [
      '-i', videoPath,
      '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k',
      '-t', '300',  // cap at 5 minutes
      '-y', audioPath,
    ])

    // 3. Send to Groq Whisper API
    console.log('[clip-library] transcribing with Groq Whisper')
    const audioData = await fs.readFile(audioPath)
    const formData = new FormData()
    formData.append('file', new Blob([audioData], { type: 'audio/mpeg' }), 'audio.mp3')
    formData.append('model', 'whisper-large-v3-turbo')
    formData.append('language', 'en')

    const whisperRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${groqKey}` },
      body: formData,
      signal: AbortSignal.timeout(60000),
    })

    if (!whisperRes.ok) {
      const errText = await whisperRes.text()
      throw new Error(`Groq Whisper error ${whisperRes.status}: ${errText.slice(0, 200)}`)
    }

    const result = await whisperRes.json()
    const transcript = (result.text || '').trim().slice(0, 3000)
    console.log(`[clip-library] transcription complete: ${transcript.length} chars`)
    return transcript
  } catch (e) {
    console.error(`[clip-library] video transcription failed: ${e.message}`)
    return ''
  } finally {
    // Cleanup temp files
    try { await fs.rm(tmpDir, { recursive: true, force: true }) } catch {}
  }
}

// ── LLM enrichment ─────────────────────────────────────────────────────────
const CATEGORY_LIST = ['marketing', 'business', 'tech', 'design', 'finance', 'fitness', 'education', 'travel', 'food', 'other']

async function enrichWithAI(item, transcript = '') {
  // Priority: Groq (free) → Moonshot → OpenRouter → OpenAI
  let apiKey = process.env.GROQ_API_KEY
  let apiBase = 'https://api.groq.com/openai/v1'
  let model = 'llama-3.3-70b-versatile'
  let extraHeaders = {}

  if (!apiKey) {
    apiKey = process.env.MOONSHOT_API_KEY
    if (apiKey) { apiBase = 'https://api.moonshot.ai/v1'; model = 'moonshot-v1-128k' }
    else {
      apiKey = process.env.OPENROUTER_API_KEY
      if (apiKey) { apiBase = 'https://openrouter.ai/api/v1'; model = 'openai/gpt-5.4'; extraHeaders = { 'HTTP-Referer': 'https://library.sharkmastertest.cfd' } }
      else {
        apiKey = process.env.OPENAI_API_KEY
        if (apiKey) { apiBase = 'https://api.openai.com/v1'; model = 'gpt-5.4' }
      }
    }
  }

  if (!apiKey) {
    console.warn('[clip-library] No API key set, skipping AI enrichment')
    return null
  }

  const prompt = `You are a knowledge extractor. Your job is to extract EVERYTHING actionable from this content so the user NEVER needs to watch it again, sign up for a course, or comment for the "full guide." Extract the complete method, not summaries.

Platform: ${item.sourcePlatform}
Content Type: ${item.contentType}
Title: ${item.title || 'Unknown'}
Creator: ${item.creatorName || 'Unknown'}
Caption/Description: ${(item.captionText || '').slice(0, 500) || 'None'}
${transcript ? `Full transcript:\n${transcript.slice(0, 3000)}` : ''}

Respond with a JSON object containing exactly these fields:
{
  "title": "clear descriptive title of what this content teaches/shows",
  "summary": "2-3 sentences: what is the core strategy/method and why it matters",
  "tags": ["up", "to", "8", "relevant", "tags"],
  "primaryCategory": "one of: ${CATEGORY_LIST.join(', ')}",
  "hookStyle": "hook type (question, shocking stat, story, visual, tutorial, controversy, none)",
  "ctaType": "CTA type (follow, link in bio, comment, share, course pitch, lead magnet, none)",
  "contentFormat": "format (talking head, b-roll, screen recording, skit, slideshow, carousel, tutorial)",
  "creatorNiche": "creator's niche",

  "keyFacts": ["Extract ALL factual claims as strings. For each, add (verified), (claimed), or (unverified). Be specific with numbers, names, tools. 3-10 facts."],

  "guide": {
    "goal": "What the viewer will achieve if they follow these steps",
    "prerequisites": ["What you need before starting (tools, accounts, skills, budget)"],
    "steps": [
      {
        "step": 1,
        "action": "Specific action to take — be detailed enough to actually DO it",
        "details": "Exact instructions, settings, prompts, or parameters mentioned",
        "tools": ["specific tools, apps, websites, or services mentioned for this step"]
      }
    ],
    "tips": ["Pro tips, warnings, or optimizations mentioned"],
    "resources": ["URLs, tool names, platforms, APIs mentioned — anything the viewer would need to look up"]
  },

  "lists": ["Any other lists, comparisons, or enumerated items not covered in the guide"]
}

CRITICAL: For the guide, extract the ACTUAL method with specific details. If they say "use this prompt," include the exact prompt. If they mention a tool, name it. If they give settings or parameters, include them. The user should be able to follow these steps without watching the video.

If the content doesn't teach anything actionable (e.g. entertainment, news), set guide to null.

Return ONLY the JSON object, no markdown.`

  const response = await fetch(`${apiBase}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      max_tokens: 1500,
    }),
    signal: AbortSignal.timeout(30000),
  })

  if (!response.ok) {
    const errorText = await response.text()
    // If OpenRouter credits depleted, retry with Moonshot
    if (response.status === 402 && process.env.MOONSHOT_API_KEY && apiBase.includes('openrouter')) {
      console.log('[clip-library] OpenRouter credits depleted, falling back to Moonshot')
      const fallbackRes = await fetch('https://api.moonshot.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.MOONSHOT_API_KEY}` },
        body: JSON.stringify({ model: 'moonshot-v1-128k', messages: [{ role: 'user', content: prompt }], temperature: 0.3, max_tokens: 600 }),
        signal: AbortSignal.timeout(30000),
      })
      if (!fallbackRes.ok) throw new Error(`Moonshot fallback error ${fallbackRes.status}`)
      const fallbackData = await fallbackRes.json()
      const fallbackContent = (fallbackData.choices[0]?.message?.content || '').trim()
      const fallbackMatch = fallbackContent.match(/\{[\s\S]*\}/)
      if (!fallbackMatch) throw new Error(`No JSON in Moonshot response`)
      return JSON.parse(fallbackMatch[0])
    }
    throw new Error(`API error ${response.status}: ${errorText.slice(0, 200)}`)
  }

  const data = await response.json()
  const content = (data.choices[0]?.message?.content || '').trim()

  // Extract JSON from response (handle potential ```json ... ``` wrapping)
  const jsonMatch = content.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error(`No JSON in AI response: ${content.slice(0, 100)}`)

  return JSON.parse(jsonMatch[0])
}

// ── Fact verification via Exa web search + Groq (real sources) ──────────────
async function searchExa(query) {
  const exaKey = process.env.EXA_API_KEY
  if (!exaKey) return []
  try {
    const res = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': exaKey },
      body: JSON.stringify({
        query,
        numResults: 3,
        type: 'neural',
        useAutoprompt: true,
        contents: { text: { maxCharacters: 500 } },
      }),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return []
    const data = await res.json()
    return (data.results || []).map(r => ({
      title: r.title || '',
      url: r.url || '',
      snippet: (r.text || '').slice(0, 500),
    }))
  } catch (e) {
    console.warn('[clip-library] Exa search failed:', e.message)
    return []
  }
}

// ── Credibility analysis (guru BS detector) ────────────────────────────────
async function analyzeCredibility(item, transcript, facts) {
  const groqKey = process.env.GROQ_API_KEY
  if (!groqKey || (!transcript && !item.captionText)) return null

  const content = transcript || item.captionText || ''
  const factsText = (facts || []).join('\n')

  try {
    // 1. Search for the creator and their claims
    const creatorQuery = `${item.creatorName || item.creatorHandle || ''} ${item.title || ''} review scam course`
    const creatorSources = await searchExa(creatorQuery)
    const sourcesText = creatorSources.length > 0
      ? creatorSources.map((s, i) => `Source ${i+1}: [${s.title}](${s.url})\n${s.snippet}`).join('\n\n')
      : '(No sources found about this creator)'

    // 2. Analyze with Groq
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${groqKey}` },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [{
          role: 'user',
          content: `You are a content credibility analyst. Analyze this video content and determine if it provides legitimate, actionable value OR if it's primarily a marketing funnel / course pitch.

## Video Content:
Title: ${item.title || 'unknown'}
Creator: ${item.creatorName || item.creatorHandle || 'unknown'}
Platform: ${item.sourcePlatform}
Transcript: ${content.slice(0, 1500)}
Claims made: ${factsText}

## Web Sources about this creator:
${sourcesText}

Analyze and respond with ONLY a JSON object:
{
  "score": <1-10, where 10 = pure actionable value, 1 = pure sales funnel>,
  "verdict": "legitimate" | "mixed" | "funnel" | "misleading",
  "monetization": "none" | "course" | "affiliate" | "coaching" | "saas" | "community" | "unknown",
  "redFlags": ["list of specific red flags found, if any"],
  "greenFlags": ["list of positive credibility signals, if any"],
  "replicability": "easy" | "moderate" | "hard" | "unrealistic",
  "replicabilityNote": "one sentence: what would it actually take to replicate this?",
  "hiddenRequirements": ["things not mentioned but required, e.g. 'large existing audience', '10 years coding experience', '$5k ad spend'"],
  "tldr": "one sentence honest assessment"
}

Be ruthless. If income claims lack proof, say so. If the strategy requires unstated prerequisites, list them. If it's a funnel, identify what they're selling.
Return ONLY the JSON object, no markdown.`
        }],
        temperature: 0.2,
        max_tokens: 500,
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const raw = (data.choices?.[0]?.message?.content || '').trim()
    const match = raw.match(/\{[\s\S]*\}/)
    if (!match) return null
    const analysis = JSON.parse(match[0])
    console.log(`[clip-library] credibility: ${analysis.verdict} (${analysis.score}/10)`)
    return analysis
  } catch (e) {
    console.warn('[clip-library] credibility analysis failed:', e.message)
    return null
  }
}

async function verifyFacts(facts) {
  if (!facts?.length) return null
  const groqKey = process.env.GROQ_API_KEY
  if (!groqKey) return null

  try {
    // 1. Batch all claims into one Exa search
    const searchQuery = facts.slice(0, 5).join('; ')
    console.log(`[clip-library] searching web to verify ${facts.length} claims`)
    const sources = await searchExa(searchQuery)
    const sourcesText = sources.length > 0
      ? sources.map((s, i) => `Source ${i+1}: [${s.title}](${s.url})\n${s.snippet}`).join('\n\n')
      : '(No web sources found — use your training knowledge only)'

    // 2. Have Groq judge claims against real sources
    const factsText = facts.map((f, i) => `${i + 1}. ${f}`).join('\n')
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${groqKey}` },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [{
          role: 'user',
          content: `You are a fact-checker. Verify each claim using ONLY the provided web sources. If a source confirms or denies a claim, cite it. If no source addresses a claim, mark it "unverifiable".

## Web Sources:
${sourcesText}

## Claims to verify:
${factsText}

Respond with ONLY a JSON array. Each object must have:
- "claim": original claim text
- "status": "verified" | "partially_true" | "false" | "unverifiable"
- "note": one-sentence explanation (max 20 words), cite the source if applicable
- "source": URL of the supporting/contradicting source, or null if none

Return ONLY the JSON array, no markdown.`
        }],
        temperature: 0.1,
        max_tokens: 600,
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const content = (data.choices?.[0]?.message?.content || '').trim()
    const match = content.match(/\[[\s\S]*\]/)
    if (!match) return null
    const verified = JSON.parse(match[0])
    console.log(`[clip-library] fact-check complete: ${verified.length} claims, ${sources.length} sources used`)
    return verified
  } catch (e) {
    console.warn('[clip-library] fact verification failed:', e.message)
    return null
  }
}

async function runEnrichment(item) {
  let transcript = ''

  // Try YouTube captions first (fastest, no download needed)
  if (item.sourcePlatform === 'youtube') {
    const videoId = extractYouTubeId(item.canonicalUrl)
    if (videoId) {
      console.log(`[clip-library] fetching YouTube captions for ${videoId}`)
      transcript = await fetchYouTubeTranscript(videoId)
      if (transcript) console.log(`[clip-library] YouTube captions: ${transcript.length} chars`)
    }
  }

  // If no transcript yet, use yt-dlp + Groq Whisper (works for IG, TikTok, FB, and YT without captions)
  // Skip video download for carousels/photos (no audio to transcribe)
  if (!transcript && item.sourceUrl && item.contentType !== 'carousel') {
    console.log(`[clip-library] no captions available, trying video transcription via Groq Whisper`)
    transcript = await transcribeVideo(item.sourceUrl, item.sourcePlatform)
  }

  // For carousels, use caption text as the "transcript" for enrichment
  if (!transcript && item.contentType === 'carousel' && item.captionText) {
    transcript = item.captionText
    console.log(`[clip-library] carousel detected, using caption text (${transcript.length} chars)`)
  }

  // If user pasted content (comments, prompts, carousel text), prepend it
  if (item.userContent) {
    transcript = `[User-provided content from post/comments]:\n${item.userContent}\n\n${transcript ? `[Transcript/Caption]:\n${transcript}` : ''}`
    console.log(`[clip-library] user content included (${item.userContent.length} chars)`)
  }

  const aiData = await enrichWithAI(item, transcript)
  if (aiData) {
    aiData._transcript = transcript
    // Verify facts if any were extracted
    if (Array.isArray(aiData.keyFacts) && aiData.keyFacts.length > 0) {
      console.log(`[clip-library] verifying ${aiData.keyFacts.length} facts via Groq`)
      const verified = await verifyFacts(aiData.keyFacts)
      if (verified) aiData.verifiedFacts = verified
    }

    // Credibility analysis (guru BS detector)
    console.log('[clip-library] running credibility analysis')
    const credibility = await analyzeCredibility(item, transcript, aiData.keyFacts)
    if (credibility) aiData.credibility = credibility
  }
  return aiData
}

function applyAIData(item, aiData) {
  if (!aiData) return
  if (aiData.title && aiData.title !== 'Unknown' && aiData.title.length > 3) {
    item.title = aiData.title
  }
  if (aiData.summary) item.summary = aiData.summary
  if (Array.isArray(aiData.tags) && aiData.tags.length > 0) item.tags = aiData.tags.slice(0, 8)
  if (aiData.primaryCategory && CATEGORY_LIST.includes(aiData.primaryCategory)) {
    item.primaryCategory = aiData.primaryCategory
  }
  item.metadataJson.ai = {
    hookStyle: aiData.hookStyle || null,
    ctaType: aiData.ctaType || null,
    contentFormat: aiData.contentFormat || null,
    creatorNiche: aiData.creatorNiche || null,
  }
  if (aiData._transcript) item.metadataJson.transcript = aiData._transcript
  if (Array.isArray(aiData.keyFacts)) item.metadataJson.ai.keyFacts = aiData.keyFacts
  if (Array.isArray(aiData.verifiedFacts)) item.metadataJson.ai.verifiedFacts = aiData.verifiedFacts
  if (aiData.credibility) item.metadataJson.ai.credibility = aiData.credibility
  if (aiData.guide) item.metadataJson.ai.guide = aiData.guide
  if (Array.isArray(aiData.lists)) item.metadataJson.ai.lists = aiData.lists
}

// ── Inject API bridge into index.html ──────────────────────────────────────
let indexHtmlCache = null
async function getIndexHtml() {
  // Always re-read in development for hot reloads
  if (indexHtmlCache && process.env.NODE_ENV === 'production') return indexHtmlCache
  const raw = await fs.readFile(path.join(DIST_DIR, 'index.html'), 'utf8')
  const apiScript = `<script>
window.clipLibrary = {
  getState: () => fetch('/api/state').then(r => r.json()),
  createLibrary: (p) => fetch('/api/libraries', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(p) }).then(r => r.json()),
  createItem: (p) => fetch('/api/items', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(p) }).then(r => r.json()),
  updateItem: (p) => fetch('/api/items/update', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(p) }).then(r => r.json()),
  deleteItem: (id) => fetch('/api/items/' + id, { method:'DELETE' }).then(r => r.json()),
  reEnrich: (id) => fetch('/api/items/re-enrich', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id}) }).then(r => r.json()),
  ocrImages: (images) => fetch('/api/ocr', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({images}) }).then(r => r.json()),
  previewUrl: (sourceUrl) => fetch('/api/items/preview', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({sourceUrl}) }).then(r => r.json()),
  getShareUrl: (libId) => window.location.origin + '/share/' + libId,
  openExternal: (url) => window.open(url, '_blank'),
};
</script>`
  indexHtmlCache = raw.replace('</head>', apiScript + '\n</head>')
  return indexHtmlCache
}

// ── Static file serving ────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf',
}

async function serveStatic(res, urlPath) {
  if (urlPath === '/' || urlPath === '/index.html') {
    const html = await getIndexHtml()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(html)
  }
  const safePath = path.normalize(urlPath).replace(/^(\.\.[\/\\])+/, '')
  const filePath = path.join(DIST_DIR, safePath)
  try {
    const data = await fs.readFile(filePath)
    const ext = path.extname(filePath)
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
    res.end(data)
  } catch {
    // SPA fallback
    const html = await getIndexHtml()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  }
}

// ── JSON body parser ───────────────────────────────────────────────────────
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', c => { body += c; if (body.length > 1e6) reject(new Error('too large')) })
    req.on('end', () => { try { resolve(JSON.parse(body)) } catch { resolve({}) } })
  })
}

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}

// ── Share page renderer ────────────────────────────────────────────────────
function renderSharePage(lib, items) {
  const esc = s => (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
  const itemCards = items.map(item => {
    const thumb = item.thumbnailUrl
      ? `<img src="${esc(item.thumbnailUrl)}" alt="${esc(item.title)}" class="s-thumb" loading="lazy"/>`
      : `<div class="s-thumb-fallback">${esc(item.sourcePlatform)}</div>`
    const tags = (item.tags||[]).slice(0,5).map(t => `<span class="s-tag">#${esc(t)}</span>`).join('')
    const ai = item.metadataJson?.ai || {}
    const insights = [
      ai.hookStyle && `<b>Hook:</b> ${esc(ai.hookStyle)}`,
      ai.contentFormat && `<b>Format:</b> ${esc(ai.contentFormat)}`,
      ai.creatorNiche && `<b>Niche:</b> ${esc(ai.creatorNiche)}`,
    ].filter(Boolean).join(' · ')
    const statusIcons = { verified: '✅', partially_true: '⚠️', false: '❌', unverifiable: '❓' }
    const verifiedFacts = (ai.verifiedFacts||[]).map(vf =>
      `<li>${statusIcons[vf.status]||'❓'} <b>${esc(vf.claim)}</b> <i style="color:#64748b;font-size:.78rem">${esc(vf.note)}</i></li>`
    ).join('')
    const facts = verifiedFacts || (ai.keyFacts||[]).map(f => `<li>${esc(f)}</li>`).join('')
    const lists = (ai.lists||[]).map(l => `<li>${esc(l)}</li>`).join('')
    const transcript = item.metadataJson?.transcript
      ? `<details class="s-transcript"><summary>📄 Transcript</summary><p>${esc(item.metadataJson.transcript)}</p></details>`
      : ''
    const knowledge = (facts || lists)
      ? `<div class="s-knowledge">
          <div class="s-knowledge-title">📚 Knowledge</div>
          ${facts ? `<div class="s-facts"><b>Key Facts:</b><ul>${facts}</ul></div>` : ''}
          ${lists ? `<div class="s-lists"><b>Lists/Steps:</b><ul>${lists}</ul></div>` : ''}
        </div>`
      : ''
    return `
      <div class="s-card">
        <a href="${esc(item.canonicalUrl)}" target="_blank" rel="noopener">${thumb}</a>
        <div class="s-info">
          <div class="s-pills">
            <span class="s-pill s-platform-${esc(item.sourcePlatform)}">${esc(item.sourcePlatform)}</span>
            <span class="s-pill">${esc(item.primaryCategory)}</span>
          </div>
          <h3><a href="${esc(item.canonicalUrl)}" target="_blank" rel="noopener">${esc(item.title)}</a></h3>
          ${item.summary ? `<p class="s-summary">${esc(item.summary)}</p>` : ''}
          <div class="s-tags">${tags}</div>
          ${insights ? `<div class="s-insights">${insights}</div>` : ''}
          ${knowledge}
          ${transcript}
        </div>
      </div>`
  }).join('\n')

  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(lib.name)} — Clip Library</title>
<meta property="og:title" content="${esc(lib.name)} — Clip Library">
<meta property="og:description" content="${items.length} clips curated in this collection">
<style>
*{box-sizing:border-box;margin:0}
body{font-family:Inter,system-ui,sans-serif;background:#020617;color:#e2e8f0;min-height:100vh;padding:1.5rem}
a{color:#60a5fa;text-decoration:none}a:hover{text-decoration:underline}
.s-header{max-width:800px;margin:0 auto 1.5rem;text-align:center}
.s-header h1{font-size:1.6rem;color:#f8fafc;margin-bottom:.4rem}
.s-header p{color:#64748b;font-size:.9rem}
.s-grid{max-width:800px;margin:0 auto;display:flex;flex-direction:column;gap:1rem}
.s-card{background:rgba(15,23,42,.75);border:1px solid rgba(148,163,184,.15);border-radius:18px;overflow:hidden;display:flex;flex-direction:row;gap:0}
.s-thumb{width:200px;min-height:140px;object-fit:cover;flex-shrink:0}
.s-thumb-fallback{width:200px;min-height:140px;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.5);color:#475569;font-size:1.2rem;flex-shrink:0}
.s-info{padding:1rem;flex:1;display:flex;flex-direction:column;gap:.5rem}
.s-info h3{font-size:1rem;color:#f8fafc;line-height:1.4}
.s-pills{display:flex;gap:.3rem;flex-wrap:wrap}
.s-pill{font-size:.72rem;padding:.15rem .5rem;border-radius:999px;border:1px solid rgba(148,163,184,.18);background:rgba(15,23,42,.7)}
.s-platform-youtube{color:#fca5a5;border-color:rgba(252,165,165,.25)}
.s-platform-instagram{color:#f9a8d4;border-color:rgba(249,168,212,.25)}
.s-platform-facebook{color:#93c5fd;border-color:rgba(147,197,253,.25)}
.s-summary{color:#94a3b8;font-size:.88rem;line-height:1.6}
.s-tags{display:flex;gap:.3rem;flex-wrap:wrap}
.s-tag{font-size:.72rem;color:#a5f3fc;border:1px solid rgba(165,243,252,.2);padding:.12rem .45rem;border-radius:999px}
.s-insights{font-size:.8rem;color:#a78bfa;padding:.5rem .7rem;background:rgba(124,58,237,.08);border:1px solid rgba(124,58,237,.2);border-radius:10px}
.s-knowledge{padding:.6rem .7rem;background:rgba(34,197,94,.06);border:1px solid rgba(34,197,94,.2);border-radius:10px;font-size:.85rem}
.s-knowledge-title{font-weight:700;color:#4ade80;font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;margin-bottom:.4rem}
.s-knowledge ul{margin:.3rem 0 .3rem 1.2rem;color:#cbd5e1}
.s-knowledge li{margin-bottom:.25rem}
.s-facts b,.s-lists b{color:#94a3b8;font-size:.8rem}
.s-transcript{margin-top:.3rem}
.s-transcript summary{cursor:pointer;color:#60a5fa;font-size:.82rem}
.s-transcript p{margin-top:.4rem;color:#94a3b8;font-size:.82rem;line-height:1.6;max-height:200px;overflow-y:auto}
@media(max-width:640px){.s-card{flex-direction:column}.s-thumb,.s-thumb-fallback{width:100%;min-height:180px}}
</style></head><body>
<div class="s-header">
  <h1>📎 ${esc(lib.name)}</h1>
  <p>${items.length} clip${items.length!==1?'s':''} · Shared from Clip Library</p>
</div>
<div class="s-grid">${itemCards}</div>
</body></html>`
}

// ── HTTP server ────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const method = req.method

  // CORS for dev
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (method === 'OPTIONS') { res.writeHead(204); return res.end() }

  try {
    // ── GET /api/state ──
    if (url.pathname === '/api/state' && method === 'GET') {
      return json(res, await readDb())
    }

    // ── GET /api/health ──
    if (url.pathname === '/api/health' && method === 'GET') {
      return json(res, { ok: true, service: 'clip-library', uptime: process.uptime() })
    }

    // ── GET /share/:libraryId ── (public read-only view)
    if (url.pathname.startsWith('/share/') && method === 'GET') {
      const libId = url.pathname.replace('/share/', '').replace(/\/$/, '')
      const db = await readDb()
      const lib = db.libraries.find(l => l.id === libId)
      if (!lib) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end('<h1>Library not found</h1>') }
      const items = db.items.filter(i => i.libraryId === libId)
      const shareHtml = renderSharePage(lib, items)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(shareHtml)
    }

    // ── GET /api/share/:libraryId ── (JSON API for shared library)
    if (url.pathname.startsWith('/api/share/') && method === 'GET') {
      const libId = url.pathname.replace('/api/share/', '').replace(/\/$/, '')
      const db = await readDb()
      const lib = db.libraries.find(l => l.id === libId)
      if (!lib) return json(res, { error: 'not found' }, 404)
      const items = db.items.filter(i => i.libraryId === libId)
      return json(res, { library: lib, items })
    }

    // ── POST /api/libraries ──
    if (url.pathname === '/api/libraries' && method === 'POST') {
      const p = await parseBody(req)
      const db = await readDb()
      const library = {
        id: `lib-${Date.now()}`, name: p.name, description: p.description || '',
        visibility: p.visibility || 'private', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      }
      db.libraries.unshift(library)
      await writeDb(db)
      return json(res, { library })
    }

    // ── POST /api/ocr ── (extract text from images via Groq Vision)
    if (url.pathname === '/api/ocr' && method === 'POST') {
      const p = await parseBody(req)
      if (!p.images || !Array.isArray(p.images) || p.images.length === 0) {
        return json(res, { error: 'images[] required (base64 data URIs)' }, 400)
      }
      const groqKey = process.env.GROQ_API_KEY
      if (!groqKey) return json(res, { error: 'GROQ_API_KEY not configured' }, 500)

      try {
        const imageContents = p.images.slice(0, 10).map((img, i) => ({
          type: 'image_url',
          image_url: { url: img.startsWith('data:') ? img : `data:image/jpeg;base64,${img}` },
        }))

        const ocrRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${groqKey}` },
          body: JSON.stringify({
            model: 'meta-llama/llama-4-scout-17b-16e-instruct',
            messages: [{
              role: 'user',
              content: [
                { type: 'text', text: `Extract ALL text from these ${p.images.length} image(s). These are screenshots of social media carousel slides containing prompts, tips, or information. Preserve formatting, line breaks, and structure. If there are multiple slides, separate them with "---". Output ONLY the extracted text, nothing else.` },
                ...imageContents,
              ],
            }],
            temperature: 0.1,
            max_tokens: 2000,
          }),
          signal: AbortSignal.timeout(30000),
        })

        if (!ocrRes.ok) {
          const errText = await ocrRes.text()
          throw new Error(`Groq Vision error ${ocrRes.status}: ${errText.slice(0, 200)}`)
        }

        const result = await ocrRes.json()
        const text = (result.choices?.[0]?.message?.content || '').trim()
        console.log(`[clip-library] OCR extracted ${text.length} chars from ${p.images.length} image(s)`)
        return json(res, { text, imageCount: p.images.length })
      } catch (e) {
        return json(res, { error: e.message }, 500)
      }
    }

    // ── POST /api/items/preview ── (fetch metadata without saving)
    if (url.pathname === '/api/items/preview' && method === 'POST') {
      const p = await parseBody(req)
      if (!p.sourceUrl) return json(res, { error: 'sourceUrl required' }, 400)
      try {
        const norm = normalizeUrl(p.sourceUrl)
        const meta = await fetchMetadata(norm.canonicalUrl, norm.sourcePlatform)
        // Check for duplicates
        const db = await readDb()
        const existing = db.items.find(i => i.canonicalUrl === norm.canonicalUrl)
        return json(res, {
          preview: {
            canonicalUrl: norm.canonicalUrl,
            sourcePlatform: norm.sourcePlatform,
            contentType: norm.contentType,
            title: meta.title || '',
            creatorName: meta.creatorName || '',
            thumbnailUrl: meta.thumbnailUrl || '',
            captionText: (meta.captionText || '').slice(0, 200),
          },
          duplicate: existing ? { id: existing.id, title: existing.title, libraryId: existing.libraryId } : null,
        })
      } catch (e) {
        return json(res, { error: e.message }, 400)
      }
    }

    // ── POST /api/items/re-enrich ── (must come before /api/items/:id routes)
    if (url.pathname === '/api/items/re-enrich' && method === 'POST') {
      const p = await parseBody(req)
      const db = await readDb()
      const item = db.items.find(i => i.id === p.id)
      if (!item) return json(res, { error: 'not found' }, 404)

      item.processingStatus = 'enriching'
      item.updatedAt = new Date().toISOString()
      await writeDb(db)

      try {
        const aiData = await runEnrichment(item)
        applyAIData(item, aiData)
      } catch (e) {
        console.error('[clip-library] re-enrichment failed:', e.message)
      }

      item.processingStatus = 'ready'
      item.updatedAt = new Date().toISOString()
      await writeDb(db)
      return json(res, { item })
    }

    // ── POST /api/items ──
    if (url.pathname === '/api/items' && method === 'POST') {
      const p = await parseBody(req)
      const db = await readDb()
      const norm = normalizeUrl(p.sourceUrl)
      const meta = await fetchMetadata(norm.canonicalUrl, norm.sourcePlatform)
      const cls = classifyItem({
        title: p.title || meta.title,
        captionText: p.captionText || meta.captionText,
        sourcePlatform: norm.sourcePlatform,
        contentType: norm.contentType,
      })

      const item = {
        id: `item-${Date.now()}`,
        libraryId: p.libraryId,
        sourceUrl: p.sourceUrl.trim(),
        canonicalUrl: norm.canonicalUrl,
        sourcePlatform: norm.sourcePlatform,
        contentType: norm.contentType,
        title: p.title || meta.title || 'Untitled clip',
        captionText: p.captionText || meta.captionText || '',
        creatorName: meta.creatorName || '',
        creatorHandle: meta.creatorHandle || '',
        thumbnailUrl: meta.thumbnailUrl || '',
        primaryCategory: cls.primaryCategory,
        summary: cls.summary,
        classificationConfidence: cls.classificationConfidence,
        tags: p.userTags?.length ? p.userTags : cls.tags,
        processingStatus: 'enriching',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        notes: p.notes || '',
        userContent: p.userContent || '',
        metadataJson: {
          extractionMethod: meta.extractionMethod,
          extractionError: meta.extractionError || null,
        },
      }

      // Run AI enrichment inline (user waits — fast with gpt-4.1-mini)
      try {
        console.log(`[clip-library] running AI enrichment for ${item.sourcePlatform} item`)
        const aiData = await runEnrichment(item)
        applyAIData(item, aiData)
        console.log('[clip-library] AI enrichment complete')
      } catch (e) {
        console.error('[clip-library] AI enrichment failed:', e.message)
      }

      item.processingStatus = 'ready'
      item.updatedAt = new Date().toISOString()

      db.items.unshift(item)
      await writeDb(db)
      return json(res, { item })
    }

    // ── POST /api/items/update ──
    if (url.pathname === '/api/items/update' && method === 'POST') {
      const p = await parseBody(req)
      const db = await readDb()
      const item = db.items.find(i => i.id === p.id)
      if (!item) return json(res, { error: 'not found' }, 404)
      Object.assign(item, {
        title: p.title ?? item.title,
        captionText: p.captionText ?? item.captionText,
        primaryCategory: p.primaryCategory ?? item.primaryCategory,
        summary: p.summary ?? item.summary,
        notes: p.notes ?? item.notes ?? '',
        userContent: p.userContent ?? item.userContent ?? '',
        tags: Array.isArray(p.tags) ? p.tags : item.tags,
        updatedAt: new Date().toISOString(),
      })
      await writeDb(db)
      return json(res, { item })
    }

    // ── DELETE /api/items/:id ──
    if (url.pathname.startsWith('/api/items/') && method === 'DELETE') {
      const itemId = url.pathname.replace('/api/items/', '')
      const db = await readDb()
      const index = db.items.findIndex(i => i.id === itemId)
      if (index === -1) return json(res, { error: 'not found' }, 404)
      db.items.splice(index, 1)
      await writeDb(db)
      return json(res, { ok: true })
    }

    // Static files
    await serveStatic(res, url.pathname)
  } catch (err) {
    console.error('[clip-library]', err)
    json(res, { error: err.message }, 500)
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[clip-library] listening on http://127.0.0.1:${PORT}`)
})
