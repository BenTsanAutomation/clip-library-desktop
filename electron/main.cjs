const { app, BrowserWindow, ipcMain, shell } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
let mainWindow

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
      metadataJson: {
        extractionMethod: 'seed',
      },
    },
  ],
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1200,
    minHeight: 760,
    backgroundColor: '#0b1020',
    title: 'Clip Library MVP',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
}

function getDbPath() {
  return path.join(app.getPath('userData'), 'clip-library-db.json')
}

async function ensureDb() {
  const dbPath = getDbPath()
  try {
    await fs.access(dbPath)
  } catch {
    await fs.writeFile(dbPath, JSON.stringify(DEFAULT_DATA, null, 2), 'utf8')
  }
}

async function readDb() {
  await ensureDb()
  const raw = await fs.readFile(getDbPath(), 'utf8')
  return JSON.parse(raw)
}

async function writeDb(data) {
  await fs.writeFile(getDbPath(), JSON.stringify(data, null, 2), 'utf8')
}

function slugify(input) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

function normalizeUrl(input) {
  const url = new URL(input.trim())
  const host = url.hostname.replace(/^www\./, '')

  let sourcePlatform = 'other'
  let contentType = 'video'

  if (host.includes('youtube.com') || host === 'youtu.be') {
    sourcePlatform = 'youtube'
    contentType = url.pathname.includes('/shorts/') ? 'short' : 'video'
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0]
      url.hostname = 'www.youtube.com'
      url.pathname = `/watch`
      url.search = `?v=${id}`
      contentType = 'video'
    }
    if (url.pathname.includes('/watch')) {
      const id = url.searchParams.get('v')
      if (id) {
        url.search = `?v=${id}`
      }
    }
    if (url.pathname.includes('/shorts/')) {
      const id = url.pathname.split('/').filter(Boolean)[1]
      url.pathname = `/shorts/${id}`
      url.search = ''
    }
  } else if (host.includes('instagram.com')) {
    sourcePlatform = 'instagram'
    const parts = url.pathname.split('/').filter(Boolean)
    const type = parts[0] || 'reel'
    contentType = type === 'reels' || type === 'reel' ? 'reel' : 'post'
    url.pathname = `/${parts.slice(0, 2).join('/')}/`
    url.search = ''
  } else if (host.includes('facebook.com') || host.includes('fb.watch')) {
    sourcePlatform = 'facebook'
    contentType = 'reel'
  }

  return {
    canonicalUrl: url.toString(),
    sourcePlatform,
    contentType,
  }
}

function extractHashtags(text) {
  return Array.from(new Set((text.match(/#[a-z0-9-_]+/gi) || []).map((tag) => tag.slice(1).toLowerCase())))
}

function inferCategory(text, sourcePlatform) {
  const lower = text.toLowerCase()
  const categoryRules = [
    { category: 'marketing', words: ['hook', 'cta', 'ads', 'ugc', 'marketing', 'copywriting', 'conversion'] },
    { category: 'business', words: ['startup', 'founder', 'sales', 'growth', 'business', 'client'] },
    { category: 'tech', words: ['ai', 'software', 'app', 'tech', 'automation', 'saas'] },
    { category: 'design', words: ['design', 'motion', 'edit', 'color', 'cinematic', 'visual'] },
    { category: 'finance', words: ['finance', 'investing', 'money', 'crypto', 'defi'] },
    { category: 'fitness', words: ['workout', 'gym', 'fitness', 'cardio', 'protein'] },
    { category: 'education', words: ['tutorial', 'lesson', 'guide', 'explained', 'how to'] },
    { category: 'travel', words: ['travel', 'hotel', 'destination', 'flight', 'beach'] },
    { category: 'food', words: ['recipe', 'food', 'meal', 'restaurant', 'cooking'] },
  ]

  for (const rule of categoryRules) {
    if (rule.words.some((word) => lower.includes(word))) return rule.category
  }

  if (sourcePlatform === 'youtube') return 'education'
  return 'other'
}

function classifyItem({ title = '', captionText = '', sourcePlatform = 'other', contentType = 'video' }) {
  const combined = `${title} ${captionText}`.trim()
  const lower = combined.toLowerCase()
  const tagSet = new Set(extractHashtags(combined))

  const keywordToTag = {
    hook: 'hooks',
    ad: 'ads',
    ads: 'ads',
    ugc: 'ugc',
    story: 'storytelling',
    storytelling: 'storytelling',
    edit: 'editing',
    editing: 'editing',
    tutorial: 'tutorial',
    guide: 'tutorial',
    ai: 'ai',
    automation: 'automation',
    saas: 'saas',
    founder: 'founder',
    crypto: 'crypto',
    fitness: 'fitness',
    travel: 'travel',
    recipe: 'recipe',
    cinematic: 'cinematic',
    design: 'design',
  }

  Object.entries(keywordToTag).forEach(([keyword, tag]) => {
    if (lower.includes(keyword)) tagSet.add(tag)
  })

  tagSet.add(sourcePlatform)
  tagSet.add(contentType === 'reel' || contentType === 'short' ? 'short-form' : 'long-form')

  const primaryCategory = inferCategory(combined, sourcePlatform)
  if (primaryCategory !== 'other') tagSet.add(primaryCategory)

  const summary = combined
    ? `${combined.slice(0, 130)}${combined.length > 130 ? '…' : ''}`
    : `Saved ${sourcePlatform} ${contentType} ready for manual enrichment.`

  const tags = Array.from(tagSet).filter(Boolean).slice(0, 8)
  const confidence = Math.min(0.95, 0.42 + tags.length * 0.06)

  return {
    primaryCategory,
    tags,
    summary,
    classificationConfidence: Number(confidence.toFixed(2)),
  }
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractMeta(html, property) {
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${property}["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${property}["']`, 'i'),
  ]
  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match?.[1]) return match[1]
  }
  return ''
}

async function fetchMetadata(sourceUrl, sourcePlatform) {
  try {
    if (sourcePlatform === 'youtube') {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(sourceUrl)}&format=json`
      const response = await fetch(oembedUrl)
      if (response.ok) {
        const data = await response.json()
        return {
          title: data.title || '',
          creatorName: data.author_name || '',
          creatorHandle: data.author_name ? `@${slugify(data.author_name)}` : '',
          thumbnailUrl: data.thumbnail_url || '',
          captionText: '',
          extractionMethod: 'youtube-oembed',
        }
      }
    }

    const response = await fetch(sourceUrl, {
      headers: {
        'user-agent': 'Mozilla/5.0 ClipLibraryMVP/0.1',
      },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const html = await response.text()

    const ldJsonMatches = Array.from(html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))
    let ldData = null
    for (const match of ldJsonMatches) {
      ldData = safeJsonParse(match[1].trim())
      if (ldData) break
    }

    const text = stripHtml(html)
    return {
      title:
        (Array.isArray(ldData) ? ldData[0]?.headline : ldData?.headline) ||
        extractMeta(html, 'og:title') ||
        extractMeta(html, 'twitter:title') ||
        '',
      captionText:
        (Array.isArray(ldData) ? ldData[0]?.description : ldData?.description) ||
        extractMeta(html, 'og:description') ||
        extractMeta(html, 'twitter:description') ||
        text.slice(0, 280),
      creatorName:
        (Array.isArray(ldData) ? ldData[0]?.author?.name : ldData?.author?.name) ||
        extractMeta(html, 'og:site_name') ||
        '',
      creatorHandle: '',
      thumbnailUrl:
        (Array.isArray(ldData) ? ldData[0]?.thumbnailUrl : ldData?.thumbnailUrl) ||
        extractMeta(html, 'og:image') ||
        '',
      extractionMethod: 'open-graph',
    }
  } catch (error) {
    return {
      title: '',
      captionText: '',
      creatorName: '',
      creatorHandle: '',
      thumbnailUrl: '',
      extractionMethod: 'fallback',
      extractionError: error.message,
    }
  }
}

ipcMain.handle('app:get-state', async () => {
  const db = await readDb()
  return db
})

ipcMain.handle('library:create', async (_event, payload) => {
  const db = await readDb()
  const library = {
    id: `lib-${Date.now()}`,
    name: payload.name,
    description: payload.description || '',
    visibility: payload.visibility || 'private',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  db.libraries.unshift(library)
  await writeDb(db)
  return { library }
})

ipcMain.handle('library:update', async (_event, payload) => {
  const db = await readDb()
  const library = db.libraries.find((entry) => entry.id === payload.id)
  if (!library) throw new Error('Library not found')
  Object.assign(library, {
    name: payload.name ?? library.name,
    description: payload.description ?? library.description,
    visibility: payload.visibility ?? library.visibility,
    updatedAt: new Date().toISOString(),
  })
  await writeDb(db)
  return { library }
})

ipcMain.handle('item:create', async (_event, payload) => {
  const db = await readDb()
  const normalization = normalizeUrl(payload.sourceUrl)
  const metadata = await fetchMetadata(normalization.canonicalUrl, normalization.sourcePlatform)
  const classification = classifyItem({
    title: payload.title || metadata.title,
    captionText: payload.captionText || metadata.captionText,
    sourcePlatform: normalization.sourcePlatform,
    contentType: normalization.contentType,
  })

  const item = {
    id: `item-${Date.now()}`,
    libraryId: payload.libraryId,
    sourceUrl: payload.sourceUrl.trim(),
    canonicalUrl: normalization.canonicalUrl,
    sourcePlatform: normalization.sourcePlatform,
    contentType: normalization.contentType,
    title: payload.title || metadata.title || 'Untitled clip',
    captionText: payload.captionText || metadata.captionText || '',
    creatorName: metadata.creatorName || '',
    creatorHandle: metadata.creatorHandle || '',
    thumbnailUrl: metadata.thumbnailUrl || '',
    primaryCategory: classification.primaryCategory,
    summary: classification.summary,
    classificationConfidence: classification.classificationConfidence,
    tags: payload.userTags?.length ? payload.userTags : classification.tags,
    processingStatus: 'ready',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    metadataJson: {
      extractionMethod: metadata.extractionMethod,
      extractionError: metadata.extractionError || null,
    },
  }

  db.items.unshift(item)
  await writeDb(db)
  return { item }
})

ipcMain.handle('item:update', async (_event, payload) => {
  const db = await readDb()
  const item = db.items.find((entry) => entry.id === payload.id)
  if (!item) throw new Error('Item not found')
  Object.assign(item, {
    title: payload.title ?? item.title,
    captionText: payload.captionText ?? item.captionText,
    primaryCategory: payload.primaryCategory ?? item.primaryCategory,
    summary: payload.summary ?? item.summary,
    tags: Array.isArray(payload.tags) ? payload.tags : item.tags,
    updatedAt: new Date().toISOString(),
  })
  await writeDb(db)
  return { item }
})

ipcMain.handle('shell:open-external', async (_event, url) => {
  await shell.openExternal(url)
  return { ok: true }
})

app.whenReady().then(async () => {
  await ensureDb()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
