import type { WorkspaceVisibility } from './workspaceVisibility'

export type ThemeMode = 'dark' | 'light' | 'system'

export interface Security {
  id: string
  name: string
  symbol: string
  alternativeId: string
  currency: string
}

export interface SecurityPrice {
  securityId: string
  priceDate: string
  close: number
  adjustedClose: number
  currency: string
  sourceSymbol: string
  fetchedAt: string
}

export interface SecurityLinkTemplate {
  faviconPath?: string
  id: string
  linkText: string
  urlPattern: string
  sortOrder: number
}

export interface TaggedSecurity extends Security {
  tagId: string
}

export interface Watchlist {
  id: string
  name: string
  sortOrder: number
  visibility?: WorkspaceVisibility
}

export interface Taxonomy {
  id: string
  name: string
  description: string
  color: string
  sortOrder: number
  visibility?: WorkspaceVisibility
}

export interface Tag {
  id: string
  taxonomyId: string
  parentId: string | null
  name: string
  description: string
  color: string
  sortOrder: number
}

export interface TagNode extends Tag {
  children: TagNode[]
}

export interface SecurityNote {
  securityId: string
  contentHtml: string
  updatedAt: string
}

export interface SecurityJournalEntry {
  id: string
  securityId: string
  entryDate: string
  contentHtml: string
  createdAt: string
  updatedAt: string
}

export interface SecurityDocument {
  id: string
  securityId: string
  title: string
  originalFilename: string
  storagePath: string
  source: string
  documentDate: string
  mimeType: string
  fileSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export interface ResearchTopicDocument extends Omit<SecurityDocument, 'securityId'> {
  topicId: string
}

export type EditorImageOwnerType = 'security' | 'topic'
export type EditorImageContentType = 'security-note' | 'security-journal' | 'topic-note' | 'topic-journal'

export interface EditorImageContext {
  ownerType: EditorImageOwnerType
  ownerId: string
  contentType: EditorImageContentType
  contentId: string
}

export interface EditorImage {
  id: string
  ownerType: EditorImageOwnerType
  ownerId: string
  originalFilename: string
  storagePath: string
  mimeType: string
  fileSize: number
  sha256: string
  orphanedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ResearchTopic {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface SecurityResearchTopic extends ResearchTopic {
  direct: boolean
  matchingTagIds: string[]
}

export interface ResearchTopicNote {
  topicId: string
  contentHtml: string
  updatedAt: string
}

export interface ResearchTopicJournalEntry {
  id: string
  topicId: string
  entryDate: string
  contentHtml: string
  createdAt: string
  updatedAt: string
}

export interface TopicRelatedSecurity extends Security {
  direct: boolean
  dynamic: boolean
}

export interface ResearchTopicRelations {
  directSecurityIds: string[]
  tagIds: string[]
  relatedSecurities: TopicRelatedSecurity[]
}

export type View =
  | { type: 'all-securities' }
  | { type: 'accounts'; kind: 'cash' | 'securities' }
  | { type: 'watchlist'; id: string }
  | { type: 'topics' }
  | { type: 'topic'; id: string }
  | { type: 'taxonomy'; id: string }
  | { type: 'security'; id: string; journalEntryId?: string }

export function buildTagTree(tags: Tag[]): TagNode[] {
  const nodes = new Map(tags.map((tag) => [tag.id, { ...tag, children: [] as TagNode[] }]))
  const roots: TagNode[] = []
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const sort = (items: TagNode[]) => {
    items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    items.forEach((item) => sort(item.children))
  }
  sort(roots)
  return roots
}

export interface ChecklistQuestion { id: string; question: string; sortOrder: number }
export type ChecklistAnswer = 'yes' | 'no' | 'na'
export interface SecurityChecklistAnswer { securityId: string; questionId: string; answer: ChecklistAnswer }
