export type Workspace = 'research' | 'portfolio'
export type WorkspaceVisibility = Workspace | 'both'

export function normalizeWorkspaceVisibility(value: unknown): WorkspaceVisibility {
  return value === 'research' || value === 'portfolio' ? value : 'both'
}

export function isVisibleInWorkspace(visibility: WorkspaceVisibility | undefined, workspace: Workspace) {
  return visibility === undefined || visibility === 'both' || visibility === workspace
}
