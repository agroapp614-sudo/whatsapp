import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import type { Conversation, Message, NavSection, WhatsAppAccount } from '../types';
import { api } from '../lib/api';
import {
  formatRemainingWindow,
  formatShortTime,
  getInitials,
  statusLabel,
} from '../lib/format';

interface MessageInboxPageProps {
  conversations: Conversation[];
  accounts: WhatsAppAccount[];
  selectedConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onRefreshConversations: () => void;
  onNavigate: (section: NavSection) => void;
  onSendTemplateForPhone: (phone: string) => void;
}

export function MessageInboxPage({
  conversations,
  accounts,
  selectedConversationId,
  onSelectConversation,
  onRefreshConversations,
  onNavigate,
  onSendTemplateForPhone,
}: MessageInboxPageProps) {
  const [search, setSearch] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.contactName.toLowerCase().includes(q) ||
        c.contactPhone.toLowerCase().includes(q) ||
        (c.lastMessageText || '').toLowerCase().includes(q),
    );
  }, [conversations, search]);

  const fetchMessages = async (convId: string) => {
    setLoadingMessages(true);
    setError(null);
    try {
      const res = await api.getConversationMessages(convId);
      setActiveConv(res.conversation);
      setMessages(res.messages);
      if (res.conversation.unreadCount > 0) {
        await api.markConversationRead(convId).catch(() => undefined);
        onRefreshConversations();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversation messages.');
    } finally {
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    if (!selectedConversationId) {
      setActiveConv(null);
      setMessages([]);
      return;
    }
    void fetchMessages(selectedConversationId);
  }, [selectedConversationId]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await Promise.resolve(onRefreshConversations());
      if (selectedConversationId) {
        await fetchMessages(selectedConversationId);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await api.sendMessages({
        accountId: activeConv.accountId,
        recipients: [activeConv.contactPhone],
        mode: 'text',
        text: draft.trim(),
      });
      const first = res.results[0];
      if (!first || first.status === 'failed') {
        setError(first?.errorMessage || 'Meta API rejected the message.');
      } else {
        setDraft('');
        await fetchMessages(activeConv.id);
        onRefreshConversations();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const renderStatusIcon = (status: Message['status']) => {
    if (status === 'read') {
      return <CheckCheck className="w-3.5 h-3.5 text-sky-600" aria-label="Read" />;
    }
    if (status === 'delivered') {
      return <CheckCheck className="w-3.5 h-3.5 text-[#607068]" aria-label="Delivered" />;
    }
    if (status === 'sent') {
      return <Check className="w-3.5 h-3.5 text-[#607068]" aria-label="Sent" />;
    }
    if (status === 'accepted') {
      return <span className="text-[10px] text-[#607068]">Accepted</span>;
    }
    if (status === 'failed') {
      return <span className="text-[10px] text-red-700 font-medium">Failed</span>;
    }
    return null;
  };

  const hasConnectedAccount = accounts.some((a) => a.status === 'connected');

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] lg:h-[calc(100vh-5rem)] min-h-[520px] gap-4">
      <div className="flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">Message Inbox</h1>
          <p className="text-sm text-[#4e5d56] mt-0.5">
            Two-way conversations received through Meta webhooks and sent via Cloud API.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="flex-1 min-h-0 bg-white border border-[#e2e8e4] rounded-xl overflow-hidden flex">
        {/* Left Conversation List */}
        <aside
          className={`w-full md:w-[320px] lg:w-[340px] border-r border-[#e2e8e4] flex flex-col shrink-0 ${
            selectedConversationId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-[#e2e8e4]">
            <div className="relative">
              <Search className="w-4 h-4 text-[#6c7c74] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search conversations"
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#f8faf9] border border-[#e2e8e4] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto crm-scroll">
            {conversations.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <MessageSquare className="w-7 h-7 text-[#9aa8a1] mx-auto mb-2.5" />
                <p className="text-sm font-medium text-[#111816]">Inbox is empty</p>
                <p className="text-xs text-[#607068] mt-1 leading-relaxed">
                  Real incoming messages from Meta webhooks and accepted outbound messages will
                  appear here.
                </p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-[#607068]">
                No conversations match “{search}”.
              </div>
            ) : (
              <ul className="divide-y divide-[#e2e8e4]">
                {filtered.map((conv) => {
                  const selected = conv.id === selectedConversationId;
                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => onSelectConversation(conv.id)}
                        className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                          selected ? 'bg-[#e8f6ed]' : 'hover:bg-[#f8faf9]'
                        }`}
                      >
                        <span className="w-10 h-10 rounded-full bg-[#dff2e6] text-[#0b5d44] text-xs font-semibold flex items-center justify-center shrink-0">
                          {getInitials(conv.contactName)}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#111816] truncate">
                              {conv.contactName}
                            </span>
                            <span className="text-[11px] font-mono text-[#6c7c74] tabular-nums shrink-0">
                              {formatShortTime(conv.lastMessageAt || conv.updatedAt)}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-[#607068] tabular-nums truncate">
                            {conv.contactPhone}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <span className="text-xs text-[#4e5d56] truncate">
                              {conv.lastMessageText || '—'}
                            </span>
                            {conv.unreadCount > 0 && (
                              <span className="text-[11px] font-mono font-semibold text-[#16a34a] shrink-0 tabular-nums">
                                {conv.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Right Conversation View */}
        <section
          className={`flex-1 flex flex-col min-w-0 bg-[#efeae2] ${
            !selectedConversationId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {!selectedConversationId ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 bg-[#f8faf9]">
              <div className="w-12 h-12 rounded-full bg-[#e8f6ed] flex items-center justify-center mb-3">
                <MessageSquare className="w-6 h-6 text-[#16a34a]" />
              </div>
              <h2 className="text-base font-semibold text-[#111816]">
                {hasConnectedAccount ? 'Select a conversation' : 'Connect a WhatsApp account'}
              </h2>
              <p className="text-sm text-[#4e5d56] max-w-sm mt-1">
                {hasConnectedAccount
                  ? 'Choose a thread on the left to review messages and reply within Meta’s 24-hour customer service window.'
                  : 'Connect an eligible WhatsApp Business number and configure your Meta webhook to start receiving and replying to messages.'}
              </p>
              {!hasConnectedAccount && (
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer"
                >
                  Go to WhatsApp Accounts
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="h-16 px-4 bg-white border-b border-[#e2e8e4] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(null)}
                    aria-label="Back to conversations"
                    className="md:hidden p-1.5 rounded-md text-[#4e5d56] hover:bg-[#f2f6f3] cursor-pointer"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <span className="w-9 h-9 rounded-full bg-[#dff2e6] text-[#0b5d44] text-xs font-semibold flex items-center justify-center shrink-0">
                    {getInitials(activeConv?.contactName || '?')}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#111816] truncate">
                      {activeConv?.contactName || 'Loading…'}
                    </div>
                    <div className="text-xs font-mono text-[#607068] tabular-nums truncate">
                      {activeConv?.contactPhone}
                      {activeConv && (
                        <>
                          {' · '}
                          <span
                            className={
                              activeConv.windowOpen ? 'text-[#16a34a] font-sans' : 'text-amber-700 font-sans'
                            }
                          >
                            {formatRemainingWindow(activeConv.windowExpiresAt)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Error Bar */}
              {error && (
                <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs text-red-800 shrink-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Messages Thread */}
              <div className="flex-1 overflow-y-auto crm-scroll p-4 space-y-2.5">
                {loadingMessages ? (
                  <div className="text-center text-xs text-[#607068] py-8">Loading messages…</div>
                ) : messages.length === 0 ? (
                  <div className="text-center text-xs text-[#607068] py-8">
                    No messages recorded in this conversation yet.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const outbound = msg.direction === 'outbound';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${outbound ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] sm:max-w-[70%] rounded-xl px-3.5 py-2.5 text-sm shadow-xs ${
                            outbound
                              ? 'bg-[#e6f6ec] border border-[#cde8d6] text-[#111816] rounded-tr-xs'
                              : 'bg-white border border-[#e2e8e4] text-[#111816] rounded-tl-xs'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.body}
                          </p>
                          {msg.errorMessage && (
                            <p className="text-xs text-red-700 mt-1">{msg.errorMessage}</p>
                          )}
                          <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] font-mono text-[#607068] tabular-nums">
                            <span>{formatShortTime(msg.timestamp)}</span>
                            {outbound && (
                              <span title={statusLabel(msg.status)}>
                                {renderStatusIcon(msg.status)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endOfMessagesRef} />
              </div>

              {/* Composer */}
              <div className="bg-white border-t border-[#e2e8e4] p-3 shrink-0">
                {activeConv && !activeConv.windowOpen ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <span>
                      The 24-hour customer service window is closed. Meta requires an approved
                      template to message this recipient.
                    </span>
                    <button
                      type="button"
                      onClick={() => onSendTemplateForPhone(activeConv.contactPhone)}
                      className="font-semibold text-[#0b5d44] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Open Message Sender
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSendReply} className="flex items-center gap-2.5">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Type a message…"
                      disabled={sending || !activeConv}
                      className="flex-1 px-4 py-2.5 text-sm bg-[#f8faf9] border border-[#e2e8e4] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a] disabled:opacity-60"
                    />
                    <button
                      type="submit"
                      disabled={sending || !draft.trim() || !activeConv}
                      aria-label="Send message"
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer disabled:bg-[#9cb5a5] disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <Send className="w-4 h-4" />
                      <span className="hidden sm:inline">{sending ? 'Sending…' : 'Send'}</span>
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
