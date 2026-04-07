export type Visibility = 'private' | 'shared'
export type SourcePlatform = 'youtube' | 'instagram' | 'tiktok' | 'facebook' | 'other'
export type ContentType = 'short' | 'reel' | 'video' | 'post' | 'carousel' | 'unknown'

export interface Library {
  id: string
  name: string
  description: string
  visibility: Visibility
  createdAt: string
  updatedAt: string
}

export interface VerifiedFact {
  claim: string
  status: 'verified' | 'partially_true' | 'false' | 'unverifiable'
  note: string
  source?: string | null
}

export interface CredibilityAnalysis {
  score: number
  verdict: 'legitimate' | 'mixed' | 'funnel' | 'misleading'
  monetization: string
  redFlags: string[]
  greenFlags: string[]
  replicability: 'easy' | 'moderate' | 'hard' | 'unrealistic'
  replicabilityNote: string
  hiddenRequirements: string[]
  tldr: string
}

export interface GuideStep {
  step: number
  action: string
  details: string
  tools: string[]
}

export interface Guide {
  goal: string
  prerequisites: string[]
  steps: GuideStep[]
  tips: string[]
  resources: string[]
}

export interface AIEnrichment {
  hookStyle?: string | null
  ctaType?: string | null
  contentFormat?: string | null
  creatorNiche?: string | null
  keyFacts?: string[]
  verifiedFacts?: VerifiedFact[]
  credibility?: CredibilityAnalysis
  guide?: Guide | null
  lists?: string[]
}

export interface ItemMetadata {
  extractionMethod?: string
  extractionError?: string | null
  ai?: AIEnrichment
  transcript?: string
  [key: string]: unknown
}

export interface SavedItem {
  id: string
  libraryId: string
  sourceUrl: string
  canonicalUrl: string
  sourcePlatform: SourcePlatform
  contentType: ContentType
  title: string
  captionText: string
  creatorName: string
  creatorHandle: string
  thumbnailUrl: string
  primaryCategory: string
  summary: string
  classificationConfidence: number
  tags: string[]
  notes: string
  userContent: string
  processingStatus: 'queued' | 'processing' | 'enriching' | 'ready' | 'failed'
  createdAt: string
  updatedAt: string
  metadataJson: ItemMetadata
}

export interface AppState {
  libraries: Library[]
  items: SavedItem[]
}

export interface CreateLibraryInput {
  name: string
  description?: string
  visibility?: Visibility
}

export interface CreateItemInput {
  libraryId: string
  sourceUrl: string
  title?: string
  captionText?: string
  userTags?: string[]
  notes?: string
  userContent?: string
}

export interface UrlPreview {
  canonicalUrl: string
  sourcePlatform: SourcePlatform
  contentType: ContentType
  title: string
  creatorName: string
  thumbnailUrl: string
  captionText: string
}

export interface PreviewResult {
  preview?: UrlPreview
  duplicate?: { id: string; title: string; libraryId: string } | null
  error?: string
}

declare global {
  interface Window {
    clipLibrary: {
      getState: () => Promise<AppState>
      createLibrary: (payload: CreateLibraryInput) => Promise<{ library: Library }>
      updateLibrary: (payload: Partial<Library> & { id: string }) => Promise<{ library: Library }>
      createItem: (payload: CreateItemInput) => Promise<{ item: SavedItem }>
      updateItem: (payload: Partial<SavedItem> & { id: string }) => Promise<{ item: SavedItem }>
      deleteItem: (id: string) => Promise<{ ok: boolean }>
      reEnrich: (id: string) => Promise<{ item: SavedItem }>
      ocrImages: (images: string[]) => Promise<{ text?: string; error?: string }>
      previewUrl: (sourceUrl: string) => Promise<PreviewResult>
      getShareUrl: (libraryId: string) => string
      openExternal: (url: string) => void
    }
  }
}
