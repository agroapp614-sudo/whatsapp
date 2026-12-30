/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, MessageSquare } from 'lucide-react';
import './lib/firebase';
import { api } from './lib/api';
import type {
  ConfigStatus,
  Contact,
  Conversation,
  DashboardSummary,
  ImportedRecipient,
  NavSection,
  SendHistoryItem,
  WhatsAppAccount,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { DashboardPage } from './pages/DashboardPage';
import { WhatsAppAccountsPage } from './pages/WhatsAppAccountsPage';
import { MessageInboxPage } from './pages/MessageInboxPage';
import { MessageSenderPage } from './pages/MessageSenderPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { ContactsPage } from './pages/ContactsPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [config, setConfig] = useState<ConfigStatus | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [accounts, setAccounts] = useState<WhatsAppAccount[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [sendHistory, setSendHistory] = useState<SendHistoryItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [preselectedPhones, setPreselectedPhones] = useState<string[]>([]);
  const [importedRecipients, setImportedRecipients] = useState<ImportedRecipient[]>([]);
  const [importedVarColumns, setImportedVarColumns] = useState<string[]>([]);
  const [importedFileName, setImportedFileName] = useState('');
  const [preselectedTemplate, setPreselectedTemplate] = useState<{
    name: string;
    language: string;
    accountId: string;
  } | null>(null);
  const [preselectedText, setPreselectedText] = useState('');

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);

    const results = await Promise.allSettled([
      api.getConfigStatus(),
      api.getDashboardSummary(),
      api.getAccounts(),
      api.getContacts(),
      api.getConversations(),
      api.getSendHistory(),
    ]);

    const [cfgRes, sumRes, accRes, ctRes, convRes, histRes] = results;
    const errors: string[] = [];

    if (cfgRes.status === 'fulfilled') {
      setConfig(cfgRes.value);
    } else {
      setConfig(null);
      errors.push(
        cfgRes.reason instanceof Error
          ? cfgRes.reason.message
          : 'Unable to load configuration status.',
      );
    }

    if (sumRes.status === 'fulfilled') {
      setSummary(sumRes.value);
    } else {
      setSummary({
        connectedAccounts: 0,
        totalAccounts: 0,
        totalContacts: 0,
        messagesSent: 0,
        messagesReceived: 0,
        connectionStatus: 'configuration_required',
        recentConversations: [],
      });
      errors.push(
        sumRes.reason instanceof Error
          ? sumRes.reason.message
          : 'Unable to load dashboard summary.',
      );
    }

    if (accRes.status === 'fulfilled') {
      setAccounts(accRes.value.accounts);
    } else {
      setAccounts([]);
      errors.push(
        accRes.reason instanceof Error ? accRes.reason.message : 'Unable to load accounts.',
      );
    }

    if (ctRes.status === 'fulfilled') {
      setContacts(ctRes.value.contacts);
    } else {
      setContacts([]);
      errors.push(
        ctRes.reason instanceof Error ? ctRes.reason.message : 'Unable to load contacts.',
      );
    }

    if (convRes.status === 'fulfilled') {
      setConversations(convRes.value.conversations);
    } else {
      setConversations([]);
      errors.push(
        convRes.reason instanceof Error
          ? convRes.reason.message
          : 'Unable to load conversations.',
      );
    }

    if (histRes.status === 'fulfilled') {
      setSendHistory(histRes.value.history);
    } else {
      setSendHistory([]);
      errors.push(
        histRes.reason instanceof Error
          ? histRes.reason.message
          : 'Unable to load message history.',
      );
    }

    if (errors.length > 0) {
      const unique = Array.from(new Set(errors));
      setLoadError(unique[0]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const unreadTotal = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations],
  );

  const handleOpenConversation = (conv: Conversation) => {
    setSelectedConversationId(conv.id);
    setActiveSection('inbox');
  };

  const handleSendToContacts = (phones: string[]) => {
    setPreselectedPhones(phones);
    setActiveSection('sender');
  };

  const handleClearPreselected = useCallback(() => {
    setPreselectedPhones([]);
  }, []);

  const handleLoadImportedToSender = useCallback(
    (recipients: ImportedRecipient[], varColumns: string[], fileName: string) => {
      setImportedRecipients(recipients);
      setImportedVarColumns(varColumns);
      setImportedFileName(fileName);
      setActiveSection('sender');
    },
    [],
  );

  const handleClearImported = useCallback(() => {
    setImportedRecipients([]);
    setImportedVarColumns([]);
    setImportedFileName('');
  }, []);

  const handleUseTemplateInSender = useCallback(
    (name: string, language: string, targetAccountId: string) => {
      setPreselectedTemplate({ name, language, accountId: targetAccountId });
      setActiveSection('sender');
    },
    [],
  );

  const handleClearPreselectedTemplate = useCallback(() => {
    setPreselectedTemplate(null);
  }, []);

  const handleUseStudioTemplate = useCallback((renderedText: string) => {
    setPreselectedText(renderedText);
    setActiveSection('sender');
  }, []);

  const handleClearPreselectedText = useCallback(() => {
    setPreselectedText('');
  }, []);

  const sectionTitle: Record<NavSection, string> = {
    dashboard: 'Dashboard',
    accounts: 'WhatsApp Accounts',
    inbox: 'Message Inbox',
    sender: 'Message Sender',
    templates: 'Templates',
    contacts: 'Contacts',
    settings: 'Settings',
  };

  return (
    <ErrorBoundary>
      <div className="h-screen w-full flex bg-[#f8faf9] text-[#111816] overflow-hidden">
        <Sidebar
          activeSection={activeSection}
          onSelect={setActiveSection}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          unreadTotal={unreadTotal}
        />

        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {/* Compact mobile header */}
          <header className="lg:hidden h-14 px-4 bg-white border-b border-[#e2e8e4] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="p-2 -ml-2 rounded-lg text-[#4e5d56] hover:bg-[#f2f6f3] cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-md bg-[#16a34a] flex items-center justify-center shrink-0">
                  <MessageSquare className="w-3.5 h-3.5 text-white" />
                </span>
                <span className="text-sm font-semibold text-[#111816] truncate">
                  {sectionTitle[activeSection]}
                </span>
              </span>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 overflow-y-auto crm-scroll">
            <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
              {activeSection === 'dashboard' && (
                <DashboardPage
                  summary={summary}
                  config={config}
                  loading={loading}
                  error={loadError}
                  onRefresh={refreshAll}
                  onNavigate={setActiveSection}
                  onOpenConversation={handleOpenConversation}
                />
              )}

              {activeSection === 'accounts' && (
                <WhatsAppAccountsPage
                  accounts={accounts}
                  config={config}
                  loading={loading}
                  onRefresh={refreshAll}
                />
              )}

              {activeSection === 'inbox' && (
                <MessageInboxPage
                  conversations={conversations}
                  accounts={accounts}
                  selectedConversationId={selectedConversationId}
                  onSelectConversation={setSelectedConversationId}
                  onRefreshConversations={refreshAll}
                  onNavigate={setActiveSection}
                  onSendTemplateForPhone={(phone) => handleSendToContacts([phone])}
                />
              )}

              {activeSection === 'sender' && (
                <MessageSenderPage
                  accounts={accounts}
                  contacts={contacts}
                  history={sendHistory}
                  preselectedPhones={preselectedPhones}
                  onClearPreselected={handleClearPreselected}
                  importedRecipients={importedRecipients}
                  importedVarColumns={importedVarColumns}
                  importedFileName={importedFileName}
                  onLoadImported={handleLoadImportedToSender}
                  onClearImported={handleClearImported}
                  preselectedTemplate={preselectedTemplate}
                  onClearPreselectedTemplate={handleClearPreselectedTemplate}
                  preselectedText={preselectedText}
                  onClearPreselectedText={handleClearPreselectedText}
                  onAfterSend={refreshAll}
                  onNavigate={setActiveSection}
                />
              )}

              {activeSection === 'templates' && (
                <TemplatesPage
                  accounts={accounts}
                  onUseTemplateInSender={handleUseTemplateInSender}
                  onUseStudioTemplate={handleUseStudioTemplate}
                />
              )}

              {activeSection === 'contacts' && (
                <ContactsPage
                  contacts={contacts}
                  loading={loading}
                  onRefresh={refreshAll}
                  onSendToContacts={handleSendToContacts}
                  onLoadImportedToSender={handleLoadImportedToSender}
                />
              )}

              {activeSection === 'settings' && (
                <SettingsPage
                  config={config}
                  accounts={accounts}
                  loading={loading}
                  onRefresh={refreshAll}
                />
              )}
            </div>
          </main>
        </div>
      </div>
    </ErrorBoundary>
  );
}
