import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import type { AppState, AIEnrichment, SavedItem, UrlPreview, VerifiedFact, CredibilityAnalysis, Guide } from './types'

type Tab = 'add' | 'library' | 'filters'

const CATEGORY_OPTIONS = [
  'marketing', 'business', 'tech', 'design', 'finance',
  'fitness', 'education', 'travel', 'food', 'other',
]

const PLATFORM_OPTIONS = ['youtube', 'instagram', 'tiktok', 'facebook', 'other']

const PLATFORM_ICONS: Record<string, string> = {
  youtube: '▶',
  instagram: '◈',
  tiktok: '♪',
  facebook: 'f',
  other: '🔗',
}

const EMPTY_STATE: AppState = { libraries: [], items: [] }

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(value))
}

// ── Spinner components ──────────────────────────────────────────────────────
function Spinner({ size = 'md' }: { size?: 'sm' | 'md' }) {
  return <span className={`spinner spinner-${size}`} aria-label="loading" />
}

// ── AI Insights block ──────────────────────────────────────────────────────
function AIInsights({ ai }: { ai: AIEnrichment }) {
  const entries = [
    ai.hookStyle && { label: 'Hook', value: ai.hookStyle },
    ai.ctaType && { label: 'CTA', value: ai.ctaType },
    ai.contentFormat && { label: 'Format', value: ai.contentFormat },
    ai.creatorNiche && { label: 'Niche', value: ai.creatorNiche },
  ].filter(Boolean) as { label: string; value: string }[]

  if (!entries.length) return null

  return (
    <div className="ai-insights">
      <div className="ai-insights-title">✨ AI Insights</div>
      <div className="ai-grid">
        {entries.map(({ label, value }) => (
          <div key={label} className="ai-item">
            <span className="ai-label">{label}</span>
            <strong className="ai-value">{value}</strong>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Knowledge block ────────────────────────────────────────────────────────
const FACT_STATUS: Record<string, { icon: string; cls: string }> = {
  verified: { icon: '✅', cls: 'fact-verified' },
  partially_true: { icon: '⚠️', cls: 'fact-partial' },
  false: { icon: '❌', cls: 'fact-false' },
  unverifiable: { icon: '❓', cls: 'fact-unknown' },
}

const VERDICT_CONFIG: Record<string, { icon: string; label: string; cls: string }> = {
  legitimate: { icon: '✅', label: 'Legit', cls: 'cred-legit' },
  mixed: { icon: '⚠️', label: 'Mixed', cls: 'cred-mixed' },
  funnel: { icon: '🎯', label: 'Sales Funnel', cls: 'cred-funnel' },
  misleading: { icon: '🚩', label: 'Misleading', cls: 'cred-misleading' },
}

const REPLICABILITY_ICONS: Record<string, string> = {
  easy: '🟢', moderate: '🟡', hard: '🟠', unrealistic: '🔴',
}

function CredibilityCard({ cred }: { cred: CredibilityAnalysis }) {
  const v = VERDICT_CONFIG[cred.verdict] || VERDICT_CONFIG.mixed
  return (
    <div className={`credibility-card ${v.cls}`}>
      <div className="cred-header">
        <span className="cred-verdict">{v.icon} {v.label}</span>
        <span className="cred-score">{cred.score}/10</span>
        {cred.monetization !== 'none' && cred.monetization !== 'unknown' && (
          <span className="cred-monetization">💰 {cred.monetization}</span>
        )}
      </div>
      <p className="cred-tldr">{cred.tldr}</p>
      <div className="cred-replicability">
        {REPLICABILITY_ICONS[cred.replicability] || '⚪'} <strong>Replicability:</strong> {cred.replicability}
        {cred.replicabilityNote && <span> — {cred.replicabilityNote}</span>}
      </div>
      {cred.hiddenRequirements?.length > 0 && (
        <div className="cred-hidden">
          <strong>⚠️ Hidden requirements:</strong>
          <ul>{cred.hiddenRequirements.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
      {cred.redFlags?.length > 0 && (
        <div className="cred-flags cred-red">
          <strong>🚩 Red flags:</strong>
          <ul>{cred.redFlags.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </div>
      )}
      {cred.greenFlags?.length > 0 && (
        <div className="cred-flags cred-green">
          <strong>✅ Green flags:</strong>
          <ul>{cred.greenFlags.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

function GuideCard({ guide }: { guide: Guide }) {
  return (
    <div className="guide-card">
      <div className="guide-header">📘 Actionable Guide</div>
      <p className="guide-goal">🎯 <strong>Goal:</strong> {guide.goal}</p>

      {guide.prerequisites?.length > 0 && (
        <div className="guide-prereqs">
          <strong>Prerequisites:</strong>
          <ul>{guide.prerequisites.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}

      <div className="guide-steps">
        {guide.steps?.map((s, i) => (
          <div key={i} className="guide-step">
            <div className="step-number">{s.step || i + 1}</div>
            <div className="step-body">
              <div className="step-action">{s.action}</div>
              {s.details && <div className="step-details">{s.details}</div>}
              {s.tools?.length > 0 && (
                <div className="step-tools">
                  {s.tools.map((t, j) => <span key={j} className="tool-pill">{t}</span>)}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {guide.tips?.length > 0 && (
        <div className="guide-tips">
          <strong>💡 Tips:</strong>
          <ul>{guide.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}

      {guide.resources?.length > 0 && (
        <div className="guide-resources">
          <strong>🔗 Resources:</strong>
          <ul>{guide.resources.map((r, i) => (
            <li key={i}>{r.startsWith('http') ? <a href={r} target="_blank" rel="noopener noreferrer">{r}</a> : r}</li>
          ))}</ul>
        </div>
      )}
    </div>
  )
}

function Knowledge({ ai, transcript }: { ai: AIEnrichment; transcript?: string }) {
  const hasVerified = ai.verifiedFacts && ai.verifiedFacts.length > 0
  const hasFacts = !hasVerified && ai.keyFacts && ai.keyFacts.length > 0
  const hasLists = ai.lists && ai.lists.length > 0
  if (!hasFacts && !hasVerified && !hasLists && !transcript) return null

  return (
    <div className="knowledge-block">
      {(hasFacts || hasVerified || hasLists) && (
        <div className="knowledge-section">
          <div className="knowledge-title">📚 Knowledge</div>
          {hasVerified && (
            <div className="knowledge-facts">
              <span className="knowledge-label">Fact-Checked Claims:</span>
              <ul className="verified-facts-list">
                {ai.verifiedFacts!.map((vf: VerifiedFact, i: number) => {
                  const st = FACT_STATUS[vf.status] || FACT_STATUS.unverifiable
                  return (
                    <li key={i} className={st.cls}>
                      <span className="fact-icon">{st.icon}</span>
                      <div className="fact-content">
                        <span className="fact-claim">{vf.claim}</span>
                        <span className="fact-note">
                          {vf.note}
                          {vf.source && (
                            <a href={vf.source} target="_blank" rel="noopener noreferrer" className="fact-source"> [source]</a>
                          )}
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          {hasFacts && (
            <div className="knowledge-facts">
              <span className="knowledge-label">Key Facts:</span>
              <ul>
                {ai.keyFacts!.map((fact, i) => (
                  <li key={i}>{fact}</li>
                ))}
              </ul>
            </div>
          )}
          {hasLists && (
            <div className="knowledge-lists">
              <span className="knowledge-label">Lists / Steps:</span>
              <ul>
                {ai.lists!.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {transcript && (
        <details className="transcript-block">
          <summary>📄 Transcript</summary>
          <p>{transcript}</p>
        </details>
      )}
    </div>
  )
}

// ── Clip card (reused in Library & Filters tabs) ────────────────────────────
function ClipCard({
  item,
  onClick,
}: {
  item: SavedItem
  onClick: () => void
}) {
  return (
    <button className="clip-card" onClick={onClick}>
      {item.thumbnailUrl ? (
        <img className="clip-thumb" src={item.thumbnailUrl} alt={item.title} loading="lazy" />
      ) : (
        <div className="clip-thumb-fallback">
          <span>{PLATFORM_ICONS[item.sourcePlatform]}</span>
        </div>
      )}
      <div className="clip-info">
        <div className="clip-topline">
          <span className={`pill platform ${item.sourcePlatform}`}>
            {PLATFORM_ICONS[item.sourcePlatform]} {item.sourcePlatform}
          </span>
          <span className="pill">{item.primaryCategory}</span>
        </div>
        <strong className="clip-title">{item.title}</strong>
        <div className="tag-row">
          {item.tags.slice(0, 4).map((tag) => (
            <span className="tag" key={tag}>#{tag}</span>
          ))}
        </div>
        <div className="clip-date">{formatDate(item.createdAt)}</div>
      </div>
    </button>
  )
}

// ── Main App ───────────────────────────────────────────────────────────────
function App() {
  const [state, setState] = useState<AppState>(EMPTY_STATE)
  const [activeTab, setActiveTab] = useState<Tab>('add')
  const [selectedLibraryId, setSelectedLibraryId] = useState<string>('')
  const [isBooting, setIsBooting] = useState(true)

  // ── Add tab state ──
  const [addUrl, setAddUrl] = useState('')
  const [addNotes, setAddNotes] = useState('')
  const [addContent, setAddContent] = useState('')
  const [ocrImages, setOcrImages] = useState<string[]>([])
  const [isOcring, setIsOcring] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [savedItem, setSavedItem] = useState<SavedItem | null>(null)
  const [saveError, setSaveError] = useState<string>('')
  const [preview, setPreview] = useState<UrlPreview | null>(null)
  const [duplicateWarning, setDuplicateWarning] = useState<string>('')
  const [isPreviewing, setIsPreviewing] = useState(false)
  const [showNewLibForm, setShowNewLibForm] = useState(false)
  const [newLibName, setNewLibName] = useState('')
  const [isCreatingLib, setIsCreatingLib] = useState(false)

  // ── Library tab state ──
  const [selectedItemId, setSelectedItemId] = useState<string>('')
  const [editingItem, setEditingItem] = useState<{ title: string; tagsText: string; notes: string; userContent: string } | null>(null)
  const [bulkSelect, setBulkSelect] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [isDeleting, setIsDeleting] = useState(false)

  // ── Filters tab state ──
  const [filterPlatform, setFilterPlatform] = useState('all')
  const [filterCategory, setFilterCategory] = useState('all')
  const [filterTag, setFilterTag] = useState('')
  const [filterText, setFilterText] = useState('')

  async function loadState() {
    const nextState = await window.clipLibrary.getState()
    setState(nextState)
    if (!selectedLibraryId && nextState.libraries[0]) {
      setSelectedLibraryId(nextState.libraries[0].id)
    }
  }

  useEffect(() => {
    loadState().finally(() => setIsBooting(false))
  }, [])

  useEffect(() => {
    if (!selectedLibraryId && state.libraries[0]) {
      setSelectedLibraryId(state.libraries[0].id)
    }
  }, [state.libraries, selectedLibraryId])

  // ── Image OCR ──
  async function handleImageFiles(files: File[]) {
    const imageFiles = files.filter(f => f.type.startsWith('image/'))
    if (!imageFiles.length) return

    const dataUris: string[] = []
    for (const file of imageFiles.slice(0, 10)) {
      const uri = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.readAsDataURL(file)
      })
      dataUris.push(uri)
    }

    setOcrImages(prev => [...prev, ...dataUris].slice(0, 10))
    setIsOcring(true)
    try {
      const result = await window.clipLibrary.ocrImages([...ocrImages, ...dataUris].slice(0, 10))
      if (result.text) {
        setAddContent(prev => prev ? `${prev}\n\n${result.text!}` : result.text!)
      }
    } catch { /* silent */ }
    setIsOcring(false)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    const files = Array.from(e.dataTransfer.files)
    handleImageFiles(files)
  }

  function handlePasteOnForm(e: React.ClipboardEvent) {
    const items = Array.from(e.clipboardData.items)
    const imageItems = items.filter(i => i.type.startsWith('image/'))
    if (imageItems.length > 0) {
      e.preventDefault()
      const files = imageItems.map(i => i.getAsFile()).filter(Boolean) as File[]
      handleImageFiles(files)
    }
  }

  // ── URL preview with debounce ──
  const previewTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const fetchPreview = useCallback(async (url: string) => {
    if (!url.trim() || !url.match(/^https?:\/\//)) {
      setPreview(null)
      setDuplicateWarning('')
      return
    }
    setIsPreviewing(true)
    try {
      const result = await window.clipLibrary.previewUrl(url.trim())
      if (result.preview) setPreview(result.preview)
      if (result.duplicate) {
        setDuplicateWarning(`⚠️ This link already exists: "${result.duplicate.title}"`)
      } else {
        setDuplicateWarning('')
      }
    } catch {
      // Silent fail — preview is optional
    } finally {
      setIsPreviewing(false)
    }
  }, [])

  useEffect(() => {
    clearTimeout(previewTimer.current)
    if (addUrl.trim().length > 10) {
      previewTimer.current = setTimeout(() => fetchPreview(addUrl), 600)
    } else {
      setPreview(null)
      setDuplicateWarning('')
    }
    return () => clearTimeout(previewTimer.current)
  }, [addUrl, fetchPreview])

  const selectedLibrary = useMemo(
    () => state.libraries.find((l) => l.id === selectedLibraryId) ?? state.libraries[0],
    [selectedLibraryId, state.libraries],
  )

  const libraryItems = useMemo(() => {
    if (!selectedLibrary) return []
    return state.items.filter((i) => i.libraryId === selectedLibrary.id)
  }, [selectedLibrary, state.items])

  const filteredItems = useMemo(() => {
    return state.items
      .filter((item) => filterPlatform === 'all' || item.sourcePlatform === filterPlatform)
      .filter((item) => filterCategory === 'all' || item.primaryCategory === filterCategory)
      .filter((item) => {
        if (!filterTag) return true
        return item.tags.some((t) => t.toLowerCase().includes(filterTag.toLowerCase()))
      })
      .filter((item) => {
        if (!filterText) return true
        const hay = `${item.title} ${item.summary} ${item.creatorName} ${item.tags.join(' ')}`.toLowerCase()
        return hay.includes(filterText.toLowerCase())
      })
  }, [state.items, filterPlatform, filterCategory, filterTag, filterText])

  const selectedItem = useMemo(
    () => libraryItems.find((i) => i.id === selectedItemId) ?? null,
    [libraryItems, selectedItemId],
  )

  // ── Handlers ──
  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!addUrl.trim() || !selectedLibrary) return
    setIsSaving(true)
    setSavedItem(null)
    setSaveError('')
    try {
      const result = await window.clipLibrary.createItem({
        libraryId: selectedLibrary.id,
        sourceUrl: addUrl.trim(),
        notes: addNotes.trim() || undefined,
        userContent: addContent.trim() || undefined,
      }) as { item?: SavedItem; error?: string }
      if (result.error) {
        setSaveError(result.error)
      } else if (result.item) {
        setSavedItem(result.item)
        setAddUrl('')
        setAddNotes('')
        setAddContent('')
        setOcrImages([])
        setPreview(null)
        setDuplicateWarning('')
        await loadState()
      } else {
        setSaveError('Unexpected response — no item returned')
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[clip-library] save failed:', msg)
      setSaveError(`Save failed: ${msg}`)
    } finally {
      setIsSaving(false)
    }
  }

  async function handleCreateLibrary(e: FormEvent) {
    e.preventDefault()
    if (!newLibName.trim()) return
    setIsCreatingLib(true)
    try {
      const result = await window.clipLibrary.createLibrary({ name: newLibName.trim() })
      setSelectedLibraryId(result.library.id)
      setNewLibName('')
      setShowNewLibForm(false)
      await loadState()
    } finally {
      setIsCreatingLib(false)
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function selectAll() {
    if (selectedIds.size === libraryItems.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(libraryItems.map(i => i.id)))
    }
  }

  async function handleBulkDelete() {
    if (!selectedIds.size) return
    if (!confirm(`Delete ${selectedIds.size} clip${selectedIds.size > 1 ? 's' : ''}? This cannot be undone.`)) return
    setIsDeleting(true)
    try {
      for (const id of selectedIds) {
        await window.clipLibrary.deleteItem(id)
      }
      setSelectedIds(new Set())
      setBulkSelect(false)
      await loadState()
    } finally {
      setIsDeleting(false)
    }
  }

  async function handleDelete(itemId: string) {
    if (!confirm('Delete this clip? This cannot be undone.')) return
    await window.clipLibrary.deleteItem(itemId)
    setSelectedItemId('')
    setEditingItem(null)
    await loadState()
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault()
    if (!selectedItem || !editingItem) return
    const tags = editingItem.tagsText
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
    await window.clipLibrary.updateItem({
      id: selectedItem.id,
      title: editingItem.title.trim(),
      tags,
      notes: editingItem.notes.trim(),
      userContent: editingItem.userContent.trim(),
    } as Partial<SavedItem> & { id: string })
    setEditingItem(null)
    await loadState()
  }

  function startEditing(item: SavedItem) {
    setEditingItem({ title: item.title, tagsText: item.tags.join(', '), notes: item.notes || '', userContent: item.userContent || '' })
  }

  function openItemDetail(item: SavedItem) {
    setSelectedLibraryId(item.libraryId)
    setSelectedItemId(item.id)
    setActiveTab('library')
  }

  if (isBooting) {
    return (
      <div className="loading-shell">
        <Spinner size="md" />
        <p>Loading...</p>
      </div>
    )
  }

  // ────────────────────────────────────────────────────────────────────────────
  return (
    <div className="app-shell">
      {/* ── Header ── */}
      <header className="app-header">
        <div className="brand">📎 Clip Library</div>
        <nav className="tab-bar">
          {(['add', 'library', 'filters'] as Tab[]).map((tab) => (
            <button
              key={tab}
              className={`tab-btn ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'add' ? '+ Add' : tab === 'library' ? 'Library' : 'Filters'}
            </button>
          ))}
        </nav>
      </header>

      {/* ── Tab content ── */}
      <main className="tab-content">

        {/* ══ Tab 1: Add ══════════════════════════════════════════════════════ */}
        {activeTab === 'add' && (
          <div className="add-tab">
            <div className="add-card">
              <h2>Save a clip</h2>

              <form onSubmit={handleSave} className="add-form" onDrop={handleDrop} onDragOver={(e) => e.preventDefault()} onPaste={handlePasteOnForm}>
                <input
                  className="url-input"
                  value={addUrl}
                  onChange={(e) => setAddUrl(e.target.value)}
                  placeholder="Paste a link (YouTube, Instagram, TikTok...)"
                  disabled={isSaving}
                  autoFocus
                  type="text"
                />

                {/* Live preview */}
                {(preview || isPreviewing) && !isSaving && (
                  <div className="url-preview">
                    {isPreviewing ? (
                      <div className="preview-loading"><Spinner size="sm" /> Looking up link...</div>
                    ) : preview && (
                      <>
                        {preview.thumbnailUrl && (
                          <img className="preview-thumb" src={preview.thumbnailUrl} alt="" />
                        )}
                        <div className="preview-info">
                          <span className={`pill platform ${preview.sourcePlatform}`}>
                            {PLATFORM_ICONS[preview.sourcePlatform]} {preview.sourcePlatform}
                          </span>
                          <strong>{preview.title || 'Untitled'}</strong>
                          {preview.creatorName && <span className="preview-creator">{preview.creatorName}</span>}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Duplicate warning */}
                {duplicateWarning && (
                  <div className="duplicate-warning">{duplicateWarning}</div>
                )}

                {/* Image drop zone */}
                <div className="image-drop-zone" onClick={() => {
                  const input = document.createElement('input')
                  input.type = 'file'
                  input.multiple = true
                  input.accept = 'image/*'
                  input.onchange = () => input.files && handleImageFiles(Array.from(input.files))
                  input.click()
                }}>
                  {ocrImages.length > 0 ? (
                    <div className="ocr-thumbs">
                      {ocrImages.map((img, i) => (
                        <div key={i} className="ocr-thumb-wrap">
                          <img src={img} className="ocr-thumb" alt="" />
                          <button type="button" className="ocr-thumb-remove" onClick={(e) => {
                            e.stopPropagation()
                            setOcrImages(prev => prev.filter((_, j) => j !== i))
                          }}>×</button>
                        </div>
                      ))}
                      {isOcring && <div className="ocr-processing"><Spinner size="sm" /> Extracting text...</div>}
                    </div>
                  ) : (
                    <div className="drop-placeholder">
                      📷 Drop screenshots here, paste from clipboard, or click to upload
                      <span className="drop-hint">Carousel slides, prompts in images — AI will extract the text</span>
                    </div>
                  )}
                </div>

                {/* Paste content (auto-filled by OCR or manual) */}
                <textarea
                  className="content-input"
                  value={addContent}
                  onChange={(e) => setAddContent(e.target.value)}
                  placeholder="📋 Extracted text / pasted content — auto-filled from screenshots, or type manually..."
                  disabled={isSaving}
                  rows={addContent ? 5 : 2}
                />

                {/* Notes */}
                <textarea
                  className="notes-input"
                  value={addNotes}
                  onChange={(e) => setAddNotes(e.target.value)}
                  placeholder="Notes (optional) — why are you saving this?"
                  disabled={isSaving}
                  rows={2}
                />

                <div className="add-row">
                  <select
                    className="lib-select"
                    value={selectedLibraryId}
                    onChange={(e) => {
                      if (e.target.value === '__new__') {
                        setShowNewLibForm(true)
                      } else {
                        setSelectedLibraryId(e.target.value)
                        setShowNewLibForm(false)
                      }
                    }}
                    disabled={isSaving}
                  >
                    {state.libraries.map((lib) => (
                      <option key={lib.id} value={lib.id}>
                        {lib.name}
                      </option>
                    ))}
                    <option value="__new__">+ New Library</option>
                  </select>
                  <button
                    type="submit"
                    className="save-btn"
                    disabled={!addUrl.trim() || isSaving || !selectedLibrary}
                  >
                    {isSaving ? (
                      <>
                        <Spinner size="sm" /> Saving...
                      </>
                    ) : (
                      'Save'
                    )}
                  </button>
                </div>
              </form>

              {/* New library inline form */}
              {showNewLibForm && (
                <form className="new-lib-form" onSubmit={handleCreateLibrary}>
                  <input
                    value={newLibName}
                    onChange={(e) => setNewLibName(e.target.value)}
                    placeholder="Library name..."
                    autoFocus
                    disabled={isCreatingLib}
                  />
                  <div className="form-row">
                    <button type="submit" disabled={isCreatingLib || !newLibName.trim()}>
                      {isCreatingLib ? 'Creating...' : 'Create'}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setShowNewLibForm(false)
                        setNewLibName('')
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Loading state */}
            {isSaving && (
              <div className="result-card loading-card">
                <Spinner size="md" />
                <p>Fetching metadata &amp; enriching with AI...</p>
              </div>
            )}

            {/* Error display */}
            {saveError && !isSaving && (
              <div className="result-card" style={{ borderColor: 'rgba(239,68,68,0.4)' }}>
                <p style={{ color: '#f87171', margin: 0 }}>⚠️ {saveError}</p>
              </div>
            )}

            {/* Result card after save */}
            {savedItem && !isSaving && (
              <div className="result-card">
                <div className="result-header">
                  <div className="result-pills">
                    <span className={`pill platform ${savedItem.sourcePlatform}`}>
                      {PLATFORM_ICONS[savedItem.sourcePlatform]} {savedItem.sourcePlatform}
                    </span>
                    <span className="pill">{savedItem.primaryCategory}</span>
                  </div>
                  <span className="saved-badge">✓ Saved</span>
                </div>

                {savedItem.thumbnailUrl && (
                  <img
                    className="result-thumb"
                    src={savedItem.thumbnailUrl}
                    alt={savedItem.title}
                  />
                )}

                <h3 className="result-title">{savedItem.title}</h3>
                <p className="result-summary">{savedItem.summary}</p>

                <div className="tag-row">
                  {savedItem.tags.map((tag) => (
                    <span className="tag" key={tag}>
                      #{tag}
                    </span>
                  ))}
                </div>

                {savedItem.notes && (
                  <div className="detail-notes">
                    <span className="notes-label">📝 Notes</span>
                    <p>{savedItem.notes}</p>
                  </div>
                )}

                {/* Credibility Analysis */}
                {(savedItem.metadataJson?.ai as AIEnrichment)?.credibility && (
                  <CredibilityCard cred={(savedItem.metadataJson.ai as AIEnrichment).credibility!} />
                )}

                {savedItem.metadataJson?.ai && (
                  <AIInsights ai={savedItem.metadataJson.ai as AIEnrichment} />
                )}

                {(savedItem.metadataJson?.ai as AIEnrichment)?.guide && (
                  <GuideCard guide={(savedItem.metadataJson.ai as AIEnrichment).guide!} />
                )}

                {savedItem.metadataJson?.ai && (
                  <Knowledge
                    ai={savedItem.metadataJson.ai as AIEnrichment}
                    transcript={savedItem.metadataJson.transcript as string | undefined}
                  />
                )}

                <div className="result-actions">
                  <button
                    className="ghost"
                    onClick={() => openItemDetail(savedItem)}
                  >
                    View in Library →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ══ Tab 2: Library ══════════════════════════════════════════════════ */}
        {activeTab === 'library' && (
          <div className="library-tab">
            {/* Library selector header */}
            {!selectedItem && (
              <div className="library-header">
                <select
                  className="lib-select lib-filter-select"
                  value={selectedLibraryId}
                  onChange={(e) => {
                    setSelectedLibraryId(e.target.value)
                    setSelectedItemId('')
                    setSelectedIds(new Set())
                  }}
                >
                  {state.libraries.map((lib) => (
                    <option key={lib.id} value={lib.id}>
                      {lib.name}
                    </option>
                  ))}
                </select>
                <span className="item-count">{libraryItems.length} clips</span>
                <button
                  className="ghost share-btn"
                  onClick={() => {
                    const url = window.clipLibrary.getShareUrl(selectedLibraryId)
                    navigator.clipboard.writeText(url)
                    alert(`Share link copied!\n${url}`)
                  }}
                >
                  🔗 Share
                </button>
                <button
                  className={`ghost bulk-toggle ${bulkSelect ? 'active' : ''}`}
                  onClick={() => { setBulkSelect(!bulkSelect); setSelectedIds(new Set()) }}
                >
                  {bulkSelect ? '✕ Cancel' : '☐ Select'}
                </button>
              </div>
            )}

            {/* Bulk action bar */}
            {bulkSelect && !selectedItem && (
              <div className="bulk-bar">
                <button className="ghost" onClick={selectAll}>
                  {selectedIds.size === libraryItems.length ? 'Deselect all' : 'Select all'}
                </button>
                <span className="bulk-count">{selectedIds.size} selected</span>
                <button
                  className="danger-btn"
                  disabled={!selectedIds.size || isDeleting}
                  onClick={handleBulkDelete}
                >
                  {isDeleting ? 'Deleting...' : `Delete (${selectedIds.size})`}
                </button>
              </div>
            )}

            {selectedItem ? (
              /* ── Detail view ── */
              <div className="detail-view">
                <button
                  className="ghost back-btn"
                  onClick={() => {
                    setSelectedItemId('')
                    setEditingItem(null)
                  }}
                >
                  ← Back
                </button>

                <div className="detail-card">
                  {selectedItem.thumbnailUrl && (
                    <img
                      className="detail-thumb"
                      src={selectedItem.thumbnailUrl}
                      alt={selectedItem.title}
                    />
                  )}

                  <div className="detail-pills">
                    <span className={`pill platform ${selectedItem.sourcePlatform}`}>
                      {PLATFORM_ICONS[selectedItem.sourcePlatform]} {selectedItem.sourcePlatform}
                    </span>
                    <span className="pill">{selectedItem.primaryCategory}</span>
                    <span className="pill">{selectedItem.contentType}</span>
                  </div>

                  {editingItem ? (
                    /* Inline edit form */
                    <form onSubmit={handleSaveEdit} className="inline-edit-form">
                      <label className="edit-label">
                        Title
                        <input
                          className="edit-input"
                          value={editingItem.title}
                          onChange={(e) =>
                            setEditingItem((cur) => cur ? { ...cur, title: e.target.value } : cur)
                          }
                        />
                      </label>
                      <label className="edit-label">
                        Tags (comma-separated)
                        <input
                          className="edit-input"
                          value={editingItem.tagsText}
                          onChange={(e) =>
                            setEditingItem((cur) => cur ? { ...cur, tagsText: e.target.value } : cur)
                          }
                          placeholder="hook, ugc, editing"
                        />
                      </label>
                      <label className="edit-label">
                        Notes
                        <textarea
                          className="edit-input"
                          value={editingItem.notes}
                          onChange={(e) =>
                            setEditingItem((cur) => cur ? { ...cur, notes: e.target.value } : cur)
                          }
                          placeholder="Your notes about this clip..."
                          rows={3}
                        />
                      </label>
                      <div className="form-row">
                        <button type="submit">Save changes</button>
                        <button type="button" className="ghost" onClick={() => setEditingItem(null)}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <h2 className="detail-title">{selectedItem.title}</h2>
                      {selectedItem.summary && (
                        <p className="detail-summary">{selectedItem.summary}</p>
                      )}
                      <div className="tag-row">
                        {selectedItem.tags.map((tag) => (
                          <span className="tag" key={tag}>#{tag}</span>
                        ))}
                      </div>
                    </>
                  )}

                  {/* User Content */}
                  {selectedItem.userContent && (
                    <div className="detail-user-content">
                      <span className="notes-label">📋 Pasted Content</span>
                      <pre>{selectedItem.userContent}</pre>
                    </div>
                  )}

                  {/* Notes */}
                  {selectedItem.notes && (
                    <div className="detail-notes">
                      <span className="notes-label">📝 Notes</span>
                      <p>{selectedItem.notes}</p>
                    </div>
                  )}

                  {/* Credibility Analysis */}
                  {(selectedItem.metadataJson?.ai as AIEnrichment)?.credibility && (
                    <CredibilityCard cred={(selectedItem.metadataJson.ai as AIEnrichment).credibility!} />
                  )}

                  {/* AI Insights */}
                  {selectedItem.metadataJson?.ai && (
                    <AIInsights ai={selectedItem.metadataJson.ai as AIEnrichment} />
                  )}

                  {/* Guide */}
                  {(selectedItem.metadataJson?.ai as AIEnrichment)?.guide && (
                    <GuideCard guide={(selectedItem.metadataJson.ai as AIEnrichment).guide!} />
                  )}

                  {/* Knowledge & Transcript */}
                  {selectedItem.metadataJson?.ai && (
                    <Knowledge
                      ai={selectedItem.metadataJson.ai as AIEnrichment}
                      transcript={selectedItem.metadataJson.transcript as string | undefined}
                    />
                  )}

                  {/* Meta info */}
                  <div className="detail-meta">
                    {selectedItem.creatorName && (
                      <span>By {selectedItem.creatorName}</span>
                    )}
                    <span>Saved {formatDate(selectedItem.createdAt)}</span>
                    <a
                      href={selectedItem.canonicalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="source-link"
                    >
                      Open source ↗
                    </a>
                  </div>

                  {/* Actions */}
                  <div className="detail-actions">
                    {!editingItem && (
                      <button className="ghost" onClick={() => startEditing(selectedItem)}>
                        Edit
                      </button>
                    )}
                    <button
                      className="ghost"
                      onClick={async () => {
                        const result = await window.clipLibrary.reEnrich(selectedItem.id)
                        await loadState()
                        setSelectedItemId(result.item.id)
                      }}
                    >
                      ✨ Re-enrich
                    </button>
                    <button className="danger-btn" onClick={() => handleDelete(selectedItem.id)}>
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* ── Grid view ── */
              <div className="clips-grid">
                {libraryItems.map((item) => (
                  <div key={item.id} className={`clip-card-wrap ${bulkSelect && selectedIds.has(item.id) ? 'selected' : ''}`}>
                    {bulkSelect && (
                      <label className="bulk-checkbox" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleSelect(item.id)}
                        />
                      </label>
                    )}
                    <ClipCard item={item} onClick={() => bulkSelect ? toggleSelect(item.id) : setSelectedItemId(item.id)} />
                  </div>
                ))}
                {!libraryItems.length && (
                  <div className="empty-state">
                    No clips yet.{' '}
                    <button className="ghost inline-btn" onClick={() => setActiveTab('add')}>
                      Add one →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ══ Tab 3: Filters ══════════════════════════════════════════════════ */}
        {activeTab === 'filters' && (
          <div className="filters-tab">
            <div className="filters-panel">
              <h2>Search &amp; Filter</h2>
              <div className="filters-grid">
                <label className="filter-label">
                  Platform
                  <select
                    value={filterPlatform}
                    onChange={(e) => setFilterPlatform(e.target.value)}
                  >
                    <option value="all">All platforms</option>
                    {PLATFORM_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="filter-label">
                  Category
                  <select
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                  >
                    <option value="all">All categories</option>
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="filter-label">
                  Tag search
                  <input
                    value={filterTag}
                    onChange={(e) => setFilterTag(e.target.value)}
                    placeholder="e.g. hooks"
                  />
                </label>
                <label className="filter-label">
                  Text search
                  <input
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="Search title, summary..."
                  />
                </label>
              </div>

              <div className="filter-meta">
                <span>
                  {filteredItems.length} result{filteredItems.length !== 1 ? 's' : ''}
                </span>
                {(filterPlatform !== 'all' || filterCategory !== 'all' || filterTag || filterText) && (
                  <button
                    className="ghost reset-btn"
                    onClick={() => {
                      setFilterPlatform('all')
                      setFilterCategory('all')
                      setFilterTag('')
                      setFilterText('')
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            <div className="clips-grid">
              {filteredItems.map((item) => (
                <ClipCard key={item.id} item={item} onClick={() => openItemDetail(item)} />
              ))}
              {!filteredItems.length && (
                <div className="empty-state">No clips match your filters.</div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

export default App
