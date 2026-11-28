import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { AppLanguage, Conversation } from '../types/provider';
import { getCopy } from '../utils/i18n';
import { BdcoderLogo } from './BdcoderLogo';

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  activeView: 'chat' | 'settings';
  providerCount: number;
  modelCount: number;
  language: AppLanguage;
  mobileOpen: boolean;
  authUser: User | null;
  authLoading: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenSettings: () => void;
  onToggleLanguage: () => void;
}

export function Sidebar({
  conversations,
  activeConversationId,
  activeView,
  providerCount,
  modelCount,
  language,
  mobileOpen,
  authUser,
  authLoading,
  authError,
  onSignIn,
  onSignOut,
  onCloseMobile,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onOpenSettings,
  onToggleLanguage,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const copy = getCopy(language);

  const filtered = conversations.filter((conv) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return conv.title.toLowerCase().includes(q);
  });

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0D1119] border-r border-slate-800/90">
      {/* Brand header with geometric B icon */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-slate-800/90 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BdcoderLogo size={26} />
          <span className="font-display text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            BdcoderAI
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="md:hidden inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary New Chat action */}
      <div className="p-3 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 transition-colors whitespace-nowrap"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{copy.newChat}</span>
        </button>

        {/* Search conversations */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={copy.searchChats}
            placeholder={copy.searchChats}
            className="w-full rounded-md border border-slate-800 bg-[#090C12] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Conversation list */}
      <nav aria-label="Conversations" className="flex-1 overflow-y-auto px-2 pb-3">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-500">
            {copy.noChats}
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filtered.map((conv) => {
              const isSelected = activeView === 'chat' && conv.id === activeConversationId;
              return (
                <li key={conv.id} className="group relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      onCloseMobile();
                    }}
                    className={`flex flex-1 min-w-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                      isSelected
                        ? 'bg-slate-800/90 text-slate-50 font-medium'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <span className="truncate">{conv.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    aria-label={`Delete conversation "${conv.title}"`}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 mr-1 inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-700/80 hover:text-red-400 transition-opacity shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Bottom Cloud Vault, Settings & Language Controls */}
      <div className="border-t border-slate-800/90 p-3 space-y-2 shrink-0">
        {/* Per-User Private Cloud Vault (Firebase Auth + Firestore) */}
        <div className="rounded-lg border border-slate-800/90 bg-[#090C12] p-2.5">
          {authUser ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100 truncate">
                  <Cloud className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {authUser.displayName || authUser.email || 'Account'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-emerald-400/90 truncate">
                  {copy.cloudSynced}
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                aria-label={copy.signOut}
                title={copy.signOut}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-800 px-2 text-[11px] font-medium text-slate-400 hover:border-slate-700 hover:bg-slate-800 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3 w-3" />
                <span>{copy.signOut}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-700/80 bg-[#111622] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:border-blue-500/70 hover:bg-slate-800/80 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {authLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400 shrink-0" />
                ) : (
                  <Cloud className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                )}
                <span>{copy.signInGoogle}</span>
              </button>
              <p className="text-[11px] text-slate-500 text-center leading-tight">
                {copy.cloudHelper}
              </p>
            </div>
          )}
          {authError && (
            <p className="mt-1.5 text-[11px] text-amber-400 leading-snug">{authError}</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'settings'
              ? 'bg-blue-500/15 text-blue-300'
              : 'text-slate-300 hover:bg-slate-800/80'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Settings className="h-4 w-4 shrink-0" />
            <span>{copy.settings}</span>
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {providerCount} / {modelCount}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label="Toggle interface language"
          className="inline-flex w-full items-center justify-center rounded-md border border-slate-800 bg-[#090C12] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800/80 transition-colors whitespace-nowrap"
        >
          {language === 'en' ? 'বাংলা ভাষা' : 'English UI'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:block w-[264px] shrink-0 h-full">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
