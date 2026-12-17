"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

interface DocumentRecord {
  id: string;
  filename: string;
  status: "processing" | "completed" | "failed" | string;
  total_chunks: number;
  total_pages: number | null;
  error: string | null;
  uploaded_at: string;
  updated_at: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | string;
  content: string;
  created_at: string;
}

interface ChatSessionSummary {
  id: string;
  document_id: string;
  filename: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  preview: string;
}

interface ChatSession extends ChatSessionSummary {
  messages: ChatMessage[];
}

export default function Home() {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [question, setQuestion] = useState("");

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [startingSession, setStartingSession] = useState(false);

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const completedDocuments = useMemo(
    () => documents.filter((doc) => doc.status === "completed"),
    [documents]
  );

  const loadDocuments = useCallback(async () => {
    const response = await fetch(`${API_BASE}/api/documents`);
    if (!response.ok) {
      throw new Error("Failed to load documents");
    }
    const data = await response.json();
    setDocuments(data.documents ?? []);
  }, []);

  const loadSessions = useCallback(async () => {
    const response = await fetch(`${API_BASE}/api/chat/sessions`);
    if (!response.ok) {
      throw new Error("Failed to load chat sessions");
    }
    const data = await response.json();
    setSessions(data.sessions ?? []);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      await Promise.all([loadDocuments(), loadSessions()]);
      setError(null);
    } catch {
      setError("Could not reach the backend. Is it running on port 8000?");
    } finally {
      setLoading(false);
    }
  }, [loadDocuments, loadSessions]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  async function openSession(sessionId: string) {
    setError(null);
    const response = await fetch(`${API_BASE}/api/chat/sessions/${sessionId}`);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail ?? "Failed to open chat");
    }

    setActiveSession(data.session);
    setSelectedDocumentId(data.session.document_id);
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!file) {
      setError("Please select a PDF, TXT, or Markdown file.");
      return;
    }

    setUploading(true);
    setMessage(null);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(`${API_BASE}/api/documents/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail ?? "Upload failed");
      }

      setMessage(
        `Uploaded "${data.document.filename}" — ${data.document.total_chunks} chunks stored.`
      );
      setFile(null);
      await loadDocuments();
      setSelectedDocumentId(data.document.id);

      const sessionResponse = await fetch(`${API_BASE}/api/chat/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document_id: data.document.id }),
      });
      const sessionData = await sessionResponse.json();

      if (!sessionResponse.ok) {
        throw new Error(sessionData.detail ?? "Could not start chat");
      }

      setActiveSession(sessionData.session);
      await loadSessions();
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : "Upload failed"
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleStartNewChat() {
    if (!selectedDocumentId) {
      setError("Select an existing document first.");
      return;
    }

    setStartingSession(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE}/api/chat/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document_id: selectedDocumentId }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail ?? "Could not start chat");
      }

      setActiveSession(data.session);
      setQuestion("");
      await loadSessions();
      setMessage(`Started new chat for ${data.session.filename}`);
    } catch (startError) {
      setError(
        startError instanceof Error ? startError.message : "Could not start chat"
      );
    } finally {
      setStartingSession(false);
    }
  }

  async function handleAsk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!question.trim()) {
      setError("Enter a question.");
      return;
    }

    if (!activeSession && !selectedDocumentId) {
      setError("Select an existing document or upload a new file.");
      return;
    }

    setAsking(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.trim(),
          top_k: 5,
          session_id: activeSession?.id,
          document_id: activeSession ? undefined : selectedDocumentId,
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail ?? "Chat request failed");
      }

      if (data.session) {
        setActiveSession(data.session);
      }
      setQuestion("");
      await loadSessions();
    } catch (askError) {
      setError(
        askError instanceof Error ? askError.message : "Chat request failed"
      );
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="min-h-full bg-zinc-50 text-zinc-900">
      <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-4">
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Existing chats</h2>
              <button
                type="button"
                onClick={refreshAll}
                className="text-xs text-zinc-500 hover:text-zinc-800"
              >
                Refresh
              </button>
            </div>

            {loading ? (
              <p className="text-sm text-zinc-500">Loading…</p>
            ) : sessions.length === 0 ? (
              <p className="text-sm text-zinc-500">No saved chats yet.</p>
            ) : (
              <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
                {sessions.map((session) => {
                  const isActive = activeSession?.id === session.id;
                  return (
                    <li key={session.id}>
                      <button
                        type="button"
                        onClick={() =>
                          openSession(session.id).catch((openError) =>
                            setError(
                              openError instanceof Error
                                ? openError.message
                                : "Failed to open chat"
                            )
                          )
                        }
                        className={`w-full rounded border px-3 py-2 text-left transition ${
                          isActive
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-200 hover:bg-zinc-50"
                        }`}
                      >
                        <p className="truncate text-sm font-medium">
                          {session.title}
                        </p>
                        <p
                          className={`mt-1 truncate text-xs ${
                            isActive ? "text-zinc-300" : "text-zinc-500"
                          }`}
                        >
                          {session.message_count} messages · {session.preview}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>

        <div className="space-y-5">
          <header className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              RAG Document Q&A
            </h1>
            <p className="text-sm text-zinc-600">
              Pick an existing file or upload a new one, then chat. Every answer
              is saved and shown in a readable history.
            </p>
          </header>

          {error && (
            <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {message && (
            <p className="rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
              {message}
            </p>
          )}

          <section className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5">
            <h2 className="text-lg font-medium">1. Choose document</h2>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-sm text-zinc-600">
                  Existing completed file
                </label>
                <select
                  value={selectedDocumentId}
                  onChange={(event) => setSelectedDocumentId(event.target.value)}
                  className="w-full rounded border border-zinc-300 px-3 py-2 text-sm"
                >
                  <option value="">Select a document…</option>
                  {completedDocuments.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.filename} ({doc.total_chunks} chunks)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleStartNewChat}
                  disabled={startingSession || !selectedDocumentId}
                  className="rounded border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-50 disabled:opacity-50"
                >
                  {startingSession ? "Starting…" : "New chat with this file"}
                </button>
              </div>

              <form className="space-y-2" onSubmit={handleUpload}>
                <label className="block text-sm text-zinc-600">
                  Or upload a new file
                </label>
                <input
                  type="file"
                  accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                  className="block w-full text-sm file:mr-3 file:rounded file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:text-white"
                  onChange={(event) =>
                    setFile(event.target.files?.[0] ?? null)
                  }
                />
                <button
                  type="submit"
                  disabled={uploading || !file}
                  className="rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {uploading ? "Uploading…" : "Upload & start chat"}
                </button>
              </form>
            </div>
          </section>

          <section className="flex min-h-[420px] flex-col rounded-lg border border-zinc-200 bg-white">
            <div className="border-b border-zinc-100 px-5 py-3">
              <h2 className="text-lg font-medium">2. Chat</h2>
              {activeSession ? (
                <p className="text-xs text-zinc-500">
                  {activeSession.filename} · {activeSession.messages.length}{" "}
                  saved messages
                </p>
              ) : (
                <p className="text-xs text-zinc-500">
                  Select an existing chat, start a new one, or upload a file.
                </p>
              )}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {!activeSession ? (
                <p className="text-sm text-zinc-500">
                  No active chat yet. Your Q&A history will appear here.
                </p>
              ) : activeSession.messages.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  Chat started. Ask your first question below.
                </p>
              ) : (
                activeSession.messages.map((item) => (
                  <MessageBubble key={item.id} message={item} />
                ))
              )}
            </div>

            <form
              onSubmit={handleAsk}
              className="border-t border-zinc-100 px-5 py-4"
            >
              <label className="mb-2 block text-sm text-zinc-600">
                Your question
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <textarea
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  rows={2}
                  placeholder="Ask about the selected document…"
                  className="min-h-[64px] flex-1 rounded border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500"
                />
                <button
                  type="submit"
                  disabled={
                    asking ||
                    !question.trim() ||
                    (!activeSession && !selectedDocumentId)
                  }
                  className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {asking ? "Thinking…" : "Send"}
                </button>
              </div>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-6 ${
          isUser
            ? "bg-zinc-900 text-white"
            : "border border-zinc-200 bg-zinc-50 text-zinc-900"
        }`}
      >
        <p className="mb-1 text-[11px] uppercase tracking-wide opacity-70">
          {isUser ? "You" : "Assistant"}
        </p>
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <div className="answer-markdown">
            <ReactMarkdown
              components={{
                p: ({ children }) => (
                  <p className="mb-3 last:mb-0">{children}</p>
                ),
                ul: ({ children }) => (
                  <ul className="mb-3 list-disc space-y-2 pl-5 last:mb-0">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="mb-3 list-decimal space-y-2 pl-5 last:mb-0">
                    {children}
                  </ol>
                ),
                li: ({ children }) => <li className="leading-6">{children}</li>,
                strong: ({ children }) => (
                  <strong className="font-semibold text-zinc-900">
                    {children}
                  </strong>
                ),
                code: ({ children }) => (
                  <code className="rounded bg-zinc-200 px-1.5 py-0.5 font-mono text-[0.85em]">
                    {children}
                  </code>
                ),
                h1: ({ children }) => (
                  <h3 className="mb-2 text-base font-semibold">{children}</h3>
                ),
                h2: ({ children }) => (
                  <h3 className="mb-2 text-base font-semibold">{children}</h3>
                ),
                h3: ({ children }) => (
                  <h3 className="mb-2 text-sm font-semibold">{children}</h3>
                ),
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}
