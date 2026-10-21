// Where a chat lives: under its project when it has one, so the address says which kind of chat it is.
export const chatPath = (id: string, projectId?: string | null) => (projectId ? `/projects/${projectId}/chat/${id}` : `/chat/${id}`);
