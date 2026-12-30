import React from 'react';
import {
  FileText,
  LayoutDashboard,
  MessageSquare,
  Send,
  Settings,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import type { NavSection } from '../types';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  unreadTotal: number;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'WhatsApp Accounts', icon: Smartphone },
  { id: 'inbox', label: 'Message Inbox', icon: MessageSquare },
  { id: 'sender', label: 'Message Sender', icon: Send },
  { id: 'templates', label: 'Templates', icon: FileText },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeSection,
  onSelect,
  mobileOpen,
  onCloseMobile,
  unreadTotal,
}: SidebarProps) {
  const handleSelect = (section: NavSection) => {
    onSelect(section);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#e2e8e4]">
      <div className="flex items-center justify-between h-16 px-5 border-b border-[#e2e8e4] shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-2.5 cursor-pointer text-left"
        >
          <span className="w-8 h-8 rounded-lg bg-[#16a34a] flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-white" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-[#111816] whitespace-nowrap">
            WhatsApp CRM
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-[#4e5d56] hover:bg-[#f2f6f3] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto crm-scroll" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-[14px] font-medium transition-colors cursor-pointer whitespace-nowrap min-h-[40px] ${
                isActive
                  ? 'bg-[#e8f6ed] text-[#0b5d44]'
                  : 'text-[#4e5d56] hover:bg-[#f4f7f5] hover:text-[#111816]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive ? 'text-[#16a34a]' : 'text-[#6c7c74]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'inbox' && unreadTotal > 0 && (
                <span className="text-xs font-mono font-medium tabular-nums text-[#0b5d44] shrink-0">
                  {unreadTotal > 99 ? '99+' : unreadTotal}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-[#e2e8e4] text-xs text-[#607068]">
        Official Meta Cloud API
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 h-full">{navContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[264px] max-w-[82vw] h-full shadow-xl z-10">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
