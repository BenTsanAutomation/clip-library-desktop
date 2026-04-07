import type { AppState, CreateItemInput, CreateLibraryInput, Library, SavedItem, Visibility } from './types'

const STORAGE_KEY = 'clip-library-web-db'

const DEFAULT_DATA: AppState = {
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
      contentType: 'short',
      title: 'Demo Short — cinematic hook reference',
      captionText: 'Fast-paced hook with strong first 2 seconds and clear CTA.',
      creatorName: 'Demo Creator',
      creatorHandle: '@demo',
      thumbnailUrl: '',
      primaryCategory: 'marketing',
      summary: 'A short-form marketing reference focused on a fast opening hook.',
      classificationConfidence: 0.81,
      tags: ['hooks', 'marketing', 'short-form', 'cta'],
      notes: '',
      userContent: '',
      processingStatus: 'ready',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      metadataJson: {
        extractionMethod: 'seed-web',
      },
    },
  ],
}

function ensureDb() {
  const existing = localStorage.getItem(STORAGE_KEY)
  if (!existing) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_DATA))
  }
}

function readDb(): AppState {
  ensureDb()
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw ? (JSON.parse(raw) as AppState) : DEFAULT_DATA
}

function writeDb(data: AppState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
}

function normalizeUrl(input: string) {
  const url = new URL(input.trim())
  const host = url.hostname.replace(/^www\./, '')

  let sourcePlatform: SavedItem['sourcePlatform'] = 'other'
  let contentType: SavedItem['contentType'] = 'video'

  if (host.includes('youtube.com') || host === 'youtu.be') {
    sourcePlatform = 'youtube'
    contentType = url.pathname.includes('/shorts/') ? 'short' : 'video'
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0]
      url.hostname = 'www.youtube.com'
      url.pathname = '/watch'
      url.search = `?v=${id}`
      contentType = 'video'
    }
    if (url.pathname.includes('/watch')) {
      const id = url.searchParams.get('v')
      if (id) url.search = `?v=${id}`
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
  } else if (host.includes('tiktok.com') || host === 'vm.tiktok.com') {
    sourcePlatform = 'tiktok'
    contentType = 'short'
  } else if (host.includes('facebook.com') || host.includes('fb.watch')) {
    sourcePlatform = 'facebook'
    contentType = 'reel'
  }

  return { canonicalUrl: url.toString(), sourcePlatform, contentType }
}

function extractHashtags(text: string) {
  return Array.from(new Set((text.match(/#[a-z0-9-_]+/gi) || []).map((tag) => tag.slice(1).toLowerCase())))
}

function inferCategory(text: string, sourcePlatform: SavedItem['sourcePlatform']) {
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

function classifyItem({ title = '', captionText = '', sourcePlatform = 'other', contentType = 'video' }: Partial<SavedItem>) {
  const combined = `${title} ${captionText}`.trim()
  const lower = combined.toLowerCase()
  const tagSet = new Set(extractHashtags(combined))

  const keywordToTag: Record<string, string> = {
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
    classificationConfidence: confidence,
  }
}

function createLibrary(payload: CreateLibraryInput) {
  const db = readDb()
  const now = new Date().toISOString()
  const library: Library = {
    id: crypto.randomUUID(),
    name: payload.name,
    description: payload.description ?? '',
    visibility: (payload.visibility ?? 'private') as Visibility,
    createdAt: now,
    updatedAt: now,
  }
  db.libraries.unshift(library)
  writeDb(db)
  return { library }
}

function createItem(payload: CreateItemInput) {
  const db = readDb()
  const now = new Date().toISOString()
  const normalized = normalizeUrl(payload.sourceUrl)
  const classified = classifyItem({
    title: payload.title,
    captionText: payload.captionText,
    sourcePlatform: normalized.sourcePlatform,
    contentType: normalized.contentType,
  })

  const item: SavedItem = {
    id: crypto.randomUUID(),
    libraryId: payload.libraryId,
    sourceUrl: payload.sourceUrl,
    canonicalUrl: normalized.canonicalUrl,
    sourcePlatform: normalized.sourcePlatform,
    contentType: normalized.contentType,
    title: payload.title?.trim() || 'Untitled clip',
    captionText: payload.captionText?.trim() || '',
    creatorName: '',
    creatorHandle: '',
    thumbnailUrl: '',
    primaryCategory: classified.primaryCategory,
    summary: classified.summary,
    classificationConfidence: classified.classificationConfidence,
    tags: Array.from(new Set([...(payload.userTags ?? []).map((tag) => tag.toLowerCase()), ...classified.tags])),
    notes: '',
    userContent: '',
    processingStatus: 'ready',
    createdAt: now,
    updatedAt: now,
    metadataJson: {
      extractionMethod: 'browser-local-storage',
      webMode: true,
    },
  }

  db.items.unshift(item)
  writeDb(db)
  return { item }
}

function updateItem(payload: Partial<SavedItem> & { id: string }) {
  const db = readDb()
  const index = db.items.findIndex((item) => item.id === payload.id)
  if (index === -1) throw new Error('Item not found')
  const current = db.items[index]
  const next: SavedItem = {
    ...current,
    ...payload,
    updatedAt: new Date().toISOString(),
  }
  db.items[index] = next
  writeDb(db)
  return { item: next }
}

export function installBrowserFallback() {
  if (typeof window === 'undefined' || window.clipLibrary) return

  window.clipLibrary = {
    getState: async () => readDb(),
    createLibrary: async (payload) => createLibrary(payload),
    updateLibrary: async () => {
      throw new Error('Library editing is not implemented in browser mode yet.')
    },
    createItem: async (payload) => createItem(payload),
    updateItem: async (payload) => updateItem(payload),
    deleteItem: async (id) => {
      const db = readDb()
      const index = db.items.findIndex((item) => item.id === id)
      if (index !== -1) {
        db.items.splice(index, 1)
        writeDb(db)
      }
      return { ok: true }
    },
    reEnrich: async () => {
      throw new Error('Re-enrich requires the server — not available in browser-local mode.')
    },
    ocrImages: async () => ({ error: 'OCR requires server' }),
    previewUrl: async () => ({ preview: undefined, duplicate: null }),
    getShareUrl: (libraryId) => `${window.location.origin}/share/${libraryId}`,
    openExternal: (url) => {
      window.open(url, '_blank', 'noopener,noreferrer')
    },
  }
}
