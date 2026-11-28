import type { AppLanguage } from '../types/provider';

export interface UiCopy {
  newChat: string;
  searchChats: string;
  noChats: string;
  settings: string;
  backToChat: string;
  providers: string;
  addCustomProvider: string;
  editProvider: string;
  providerName: string;
  providerNamePlaceholder: string;
  baseUrl: string;
  baseUrlPlaceholder: string;
  apiKey: string;
  apiKeyPlaceholder: string;
  apiFormat: string;
  addModel: string;
  addModelPlaceholder: string;
  addModelHelper: string;
  fetchingModels: string;
  modelsAvailable: string;
  addedModels: string;
  noModelsAdded: string;
  saveProvider: string;
  updateProvider: string;
  cancel: string;
  deleteProvider: string;
  selectModel: string;
  modelInfo: string;
  refreshInfo: string;
  composerPlaceholder: string;
  attachFiles: string;
  send: string;
  stop: string;
  systemPrompt: string;
  temperature: string;
  maxOutputTokens: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  quickTemplates: string;
  contextWindow: string;
  compactNow: string;
  compacting: string;
  downloadZip: string;
  signInGoogle: string;
  signOut: string;
  cloudSynced: string;
  cloudHelper: string;
}

const EN_COPY: UiCopy = {
  newChat: 'New Chat',
  searchChats: 'Search conversations...',
  noChats: 'No conversations yet',
  settings: 'Settings',
  backToChat: 'Back to Chat',
  providers: 'Custom Providers',
  addCustomProvider: 'Add Custom Provider',
  editProvider: 'Edit Custom Provider',
  providerName: 'Provider Name',
  providerNamePlaceholder: 'e.g. Z Code AI, OpenRouter, My Gateway',
  baseUrl: 'Base URL',
  baseUrlPlaceholder: 'https://api.zcode.ai/v1',
  apiKey: 'API Key',
  apiKeyPlaceholder: 'Enter your provider API key',
  apiFormat: 'API Format',
  addModel: 'Add Model',
  addModelPlaceholder: 'Type first letter (e.g. b, z, c, g, d) to auto-fetch models...',
  addModelHelper: 'Models are automatically fetched from the provider as soon as you start typing.',
  fetchingModels: 'Fetching models from provider...',
  modelsAvailable: 'models discovered from provider',
  addedModels: 'Added Models',
  noModelsAdded: 'No models added yet. Type above to search and add models from this provider.',
  saveProvider: 'Save Provider',
  updateProvider: 'Save Changes',
  cancel: 'Cancel',
  deleteProvider: 'Delete',
  selectModel: 'Select Model',
  modelInfo: 'Model Info',
  refreshInfo: 'Refresh from provider',
  composerPlaceholder: 'Message BdcoderAI... attach any file, photo, or ZIP (Enter to send)',
  attachFiles: 'Attach file, photo, or ZIP',
  send: 'Send',
  stop: 'Stop',
  systemPrompt: 'Additional System Prompt',
  temperature: 'Temperature',
  maxOutputTokens: 'Max Output',
  welcomeTitle: 'BdcoderAI',
  welcomeSubtitle:
    'Connect any custom AI provider like Z Code AI, attach any file, photo, or ZIP, auto-package deliverables as ZIP, and stay continuously in context with 85% smart compaction.',
  quickTemplates: 'Quick presets',
  contextWindow: 'Context Window',
  compactNow: 'Compact Now',
  compacting: 'Compacting context...',
  downloadZip: 'Download ZIP',
  signInGoogle: 'Sign in with Google',
  signOut: 'Sign out',
  cloudSynced: 'Cloud Vault synced',
  cloudHelper: 'Save API keys privately in cloud',
};

const BN_COPY: UiCopy = {
  newChat: 'নতুন চ্যাট',
  searchChats: 'চ্যাট খুঁজুন...',
  noChats: 'এখনও কোনো চ্যাট নেই',
  settings: 'সেটিংস',
  backToChat: 'চ্যাটে ফিরুন',
  providers: 'কাস্টম প্রোভাইডার',
  addCustomProvider: 'অ্যাড কাস্টম প্রোভাইডার',
  editProvider: 'প্রোভাইডার এডিট করুন',
  providerName: 'প্রোভাইডারের নাম',
  providerNamePlaceholder: 'যেমন: Z Code AI, OpenRouter',
  baseUrl: 'বেস ইউআরএল (Base URL)',
  baseUrlPlaceholder: 'https://api.zcode.ai/v1',
  apiKey: 'এপিআই কী (API Key)',
  apiKeyPlaceholder: 'আপনার প্রোভাইডারের API Key দিন',
  apiFormat: 'এপিআই ফরম্যাট',
  addModel: 'অ্যাড মডেল',
  addModelPlaceholder: 'মডেলের প্রথম অক্ষর লিখুন (যেমন b, z, c, g) অটোমেটিক ফেচ হবে...',
  addModelHelper: 'প্রথম অক্ষর লেখার সাথে সাথে প্রোভাইডার থেকে মিল থাকা মডেল অটোমেটিক ফেচ হবে।',
  fetchingModels: 'প্রোভাইডার থেকে মডেল ফেচ হচ্ছে...',
  modelsAvailable: 'টি মডেল প্রোভাইডার থেকে পাওয়া গেছে',
  addedModels: 'যুক্ত করা মডেলসমূহ',
  noModelsAdded: 'এখনও কোনো মডেল যুক্ত করা হয়নি। উপরে টাইপ করে মডেল সিলেক্ট করুন।',
  saveProvider: 'প্রোভাইডার সেভ করুন',
  updateProvider: 'পরিবর্তন সেভ করুন',
  cancel: 'বাতিল',
  deleteProvider: 'মুছুন',
  selectModel: 'মডেল সিলেক্ট করুন',
  modelInfo: 'মডেল ইনফো',
  refreshInfo: 'প্রোভাইডার থেকে রিফ্রেশ',
  composerPlaceholder: 'BdcoderAI-কে লিখুন... যেকোনো ফাইল, ছবি বা ZIP অ্যাটাচ করুন',
  attachFiles: 'ফাইল, ছবি বা ZIP অ্যাটাচ করুন',
  send: 'পাঠান',
  stop: 'থামান',
  systemPrompt: 'অতিরিক্ত সিস্টেম প্রম্পট',
  temperature: 'টেম্পারেচার',
  maxOutputTokens: 'সর্বোচ্চ আউটপুট',
  welcomeTitle: 'BdcoderAI',
  welcomeSubtitle:
    'যেকোনো কাস্টম API প্রোভাইডার যুক্ত করুন, ফাইল/ছবি/ZIP অ্যাটাচ করুন, কাজ শেষে অটোমেটিক ZIP ডাউনলোড করুন এবং ৮৫% কনটেক্সট পূর্ণ হলে স্মার্ট সামারি কম্প্যাকশন পান।',
  quickTemplates: 'কুইক প্রিসেট',
  contextWindow: 'কনটেক্সট উইন্ডো',
  compactNow: 'এখনই কম্প্যাক্ট করুন',
  compacting: 'কনটেক্সট কম্প্যাক্ট হচ্ছে...',
  downloadZip: 'ZIP ডাউনলোড করুন',
  signInGoogle: 'Google দিয়ে সাইন ইন',
  signOut: 'সাইন আউট',
  cloudSynced: 'ক্লাউড ভল্ট সিঙ্কড',
  cloudHelper: 'আপনার API key ক্লাউডে নিরাপদে সেভ থাকবে',
};

export function getCopy(lang: AppLanguage): UiCopy {
  return lang === 'bn' ? BN_COPY : EN_COPY;
}
