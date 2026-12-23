// Where a chat lives: under its project or notebook when it has one, an agent run on the Agent tab, so the address says
// which kind of chat it is.
export const chatPath = (id: string, projectId?: string | null, notebookId?: string | null, agentDir?: string | null, boardId?: string | null) =>
  boardId ? `/generation/${boardId}?chat=${id}` : agentDir != null ? `/agent/${id}` : projectId ? `/trevs/${projectId}/chat/${id}` : notebookId ? `/notebooks/${notebookId}/chat/${id}` : `/chat/${id}`;
