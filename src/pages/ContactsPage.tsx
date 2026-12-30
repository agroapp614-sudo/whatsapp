import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { Contact, ImportedRecipient } from '../types';
import { api } from '../lib/api';
import { formatDateTime, isValidE164, normalizePhoneClient } from '../lib/format';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ImportNumbersModal } from '../components/ImportNumbersModal';

interface ContactsPageProps {
  contacts: Contact[];
  loading: boolean;
  onRefresh: () => void;
  onSendToContacts: (phones: string[]) => void;
  onLoadImportedToSender?: (
    recipients: ImportedRecipient[],
    varColumns: string[],
    fileName: string,
  ) => void;
}

export function ContactsPage({
  contacts,
  loading,
  onRefresh,
  onSendToContacts,
  onLoadImportedToSender,
}: ContactsPageProps) {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q),
    );
  }, [contacts, search]);

  const allFilteredSelected =
    filteredContacts.length > 0 && filteredContacts.every((c) => selectedIds.includes(c.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const visibleIds = new Set(filteredContacts.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      setSelectedIds((prev) => {
        const merged = new Set(prev);
        for (const c of filteredContacts) merged.add(c.id);
        return Array.from(merged);
      });
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openAddModal = () => {
    setEditing(null);
    setNameInput('');
    setPhoneInput('');
    setNotesInput('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (contact: Contact) => {
    setEditing(contact);
    setNameInput(contact.name);
    setPhoneInput(contact.phone);
    setNotesInput(contact.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = nameInput.trim();
    const normalizedPhone = normalizePhoneClient(phoneInput);

    if (!trimmedName) {
      setFormError('Enter a contact name.');
      return;
    }
    if (!isValidE164(normalizedPhone)) {
      setFormError('Enter a valid phone number with country code (e.g. +14155550199).');
      return;
    }

    setFormBusy(true);
    try {
      if (editing) {
        await api.updateContact(editing.id, {
          name: trimmedName,
          phone: normalizedPhone,
          notes: notesInput.trim(),
        });
        setFeedback({ type: 'success', text: `Updated ${trimmedName}.` });
      } else {
        await api.createContact({
          name: trimmedName,
          phone: normalizedPhone,
          notes: notesInput.trim(),
        });
        setFeedback({ type: 'success', text: `Added ${trimmedName} to contacts.` });
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save contact.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.deleteContact(deleteTarget.id);
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
      setFeedback({ type: 'success', text: `Deleted ${deleteTarget.name}.` });
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete contact.',
      });
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleImportSaved = (summaryText: string) => {
    setFeedback({ type: 'success', text: summaryText });
    onRefresh();
  };

  const handleSendSelected = () => {
    const phones = contacts
      .filter((c) => selectedIds.includes(c.id))
      .map((c) => c.phone);
    if (phones.length > 0) {
      onSendToContacts(phones);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">Contacts</h1>
          <p className="text-sm text-[#4e5d56] mt-1">
            Manage phone numbers with international country codes, import or export CSV files, and
            select recipients for messaging.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Upload className="w-4 h-4" />
            Import CSV / Excel
          </button>
          <a
            href={api.exportContactsUrl}
            download="whatsapp-crm-contacts.csv"
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
              contacts.length === 0 ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <Download className="w-4 h-4" />
            Export CSV
          </a>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            Add Contact
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-3 p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-[#eefaf2] border-[#b7e4c7] text-[#0b5d44]'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <section className="bg-white border border-[#e2e8e4] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#e2e8e4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6c7c74] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, phone number, or notes"
              className="w-full pl-9 pr-3.5 py-2 text-sm border border-[#e2e8e4] rounded-lg bg-[#f8faf9] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
            />
          </div>

          <div className="flex items-center gap-3">
            {selectedIds.length > 0 && (
              <>
                <span className="text-sm text-[#4e5d56] tabular-nums">
                  {selectedIds.length} selected
                </span>
                <button
                  type="button"
                  onClick={handleSendSelected}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Message
                </button>
              </>
            )}
            <span className="text-xs text-[#6c7c74] font-mono tabular-nums whitespace-nowrap">
              {filteredContacts.length} total
            </span>
          </div>
        </div>

        {loading && contacts.length === 0 ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 rounded-lg bg-[#f2f6f3] animate-pulse" />
            ))}
          </div>
        ) : contacts.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-11 h-11 rounded-full bg-[#f2f6f3] flex items-center justify-center mx-auto mb-3">
              <Users className="w-5 h-5 text-[#6c7c74]" />
            </div>
            <p className="text-sm font-semibold text-[#111816]">No contacts saved yet</p>
            <p className="text-sm text-[#4e5d56] max-w-md mx-auto mt-1">
              Add a contact manually or import a CSV with <span className="font-mono text-xs">name</span> and{' '}
              <span className="font-mono text-xs">phone</span> columns (E.164 format with country code).
            </p>
            <div className="mt-5 flex items-center justify-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={openAddModal}
                className="px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer"
              >
                Add first contact
              </button>
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer"
              >
                Import CSV / Excel
              </button>
            </div>
          </div>
        ) : filteredContacts.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#4e5d56]">
            No contacts matched “{search}”.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e2e8e4] bg-[#f8faf9] text-xs font-medium text-[#4e5d56]">
                  <th className="py-3 pl-5 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all contacts"
                      className="w-4 h-4 accent-[#16a34a] rounded cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">Name</th>
                  <th className="py-3 px-4 whitespace-nowrap">Phone Number</th>
                  <th className="py-3 px-4 whitespace-nowrap">Notes</th>
                  <th className="py-3 px-4 whitespace-nowrap">Updated</th>
                  <th className="py-3 pl-4 pr-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e8e4] text-sm">
                {filteredContacts.map((contact) => {
                  const checked = selectedIds.includes(contact.id);
                  return (
                    <tr
                      key={contact.id}
                      className={`hover:bg-[#f8faf9] ${checked ? 'bg-[#f1faf4]' : ''}`}
                    >
                      <td className="py-3 pl-5 pr-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(contact.id)}
                          aria-label={`Select ${contact.name}`}
                          className="w-4 h-4 accent-[#16a34a] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111816] whitespace-nowrap">
                        {contact.name}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#111816] tabular-nums whitespace-nowrap">
                        {contact.phone}
                      </td>
                      <td className="py-3 px-4 text-[#4e5d56] max-w-xs truncate">
                        {contact.notes || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#607068] font-mono tabular-nums whitespace-nowrap">
                        {formatDateTime(contact.updatedAt)}
                      </td>
                      <td className="py-3 pl-4 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSendToContacts([contact.phone])}
                            aria-label={`Message ${contact.name}`}
                            className="p-2 text-[#4e5d56] hover:text-[#16a34a] hover:bg-[#e8f6ed] rounded-md transition-colors cursor-pointer"
                          >
                            <Send className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(contact)}
                            aria-label={`Edit ${contact.name}`}
                            className="p-2 text-[#4e5d56] hover:text-[#111816] hover:bg-[#f2f6f3] rounded-md transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(contact)}
                            aria-label={`Delete ${contact.name}`}
                            className="p-2 text-[#4e5d56] hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Contact Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveContact}
            className="w-full max-w-md bg-white border border-[#e2e8e4] rounded-xl shadow-lg p-6"
          >
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="text-lg font-semibold text-[#111816]">
                {editing ? 'Edit contact' : 'Add contact'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={formBusy}
                aria-label="Close modal"
                className="p-1 text-[#4e5d56] hover:text-[#111816] rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {formError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="contact-name"
                  className="block text-sm font-medium text-[#111816] mb-1.5"
                >
                  Contact name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  maxLength={120}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Full name"
                  required
                  className="w-full px-3.5 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-phone"
                  className="block text-sm font-medium text-[#111816] mb-1.5"
                >
                  Phone number (with country code)
                </label>
                <input
                  id="contact-phone"
                  type="tel"
                  maxLength={20}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+14155550199"
                  required
                  className="w-full px-3.5 py-2 text-sm font-mono border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
                />
                <p className="text-xs text-[#607068] mt-1">
                  Use international E.164 format starting with +.
                </p>
              </div>

              <div>
                <label
                  htmlFor="contact-notes"
                  className="block text-sm font-medium text-[#111816] mb-1.5"
                >
                  Notes (optional)
                </label>
                <textarea
                  id="contact-notes"
                  rows={2}
                  maxLength={500}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Short note about this contact"
                  className="w-full px-3.5 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a] resize-none"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={formBusy}
                className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f8faf9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formBusy}
                className="px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer disabled:opacity-50"
              >
                {formBusy ? 'Saving…' : editing ? 'Save changes' : 'Add contact'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Contact Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete contact?"
        description={
          deleteTarget
            ? `Permanently remove ${deleteTarget.name} (${deleteTarget.phone}) from your contacts list.`
            : ''
        }
        confirmLabel="Delete contact"
        destructive
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Smart CSV / Excel Import Modal */}
      <ImportNumbersModal
        open={importModalOpen}
        mode="contacts"
        onClose={() => setImportModalOpen(false)}
        onContactsSaved={handleImportSaved}
        onLoadToSender={onLoadImportedToSender}
      />
    </div>
  );
}
