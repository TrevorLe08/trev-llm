import type { Provider, ProviderCategory } from '@/types.ts';

export interface ProviderPreset {
  id: string;
  name: string;
  kind: Provider['kind'];
  url: string;
  keys?: string;
  category: ProviderCategory;
  desc: string;
  placeholderUrl?: string;
  custom?: boolean;
  genericIcon?: boolean;
  tag?: string;
  hosts?: string[];
  localPorts?: string[];
}

export const PROVIDER_CATALOG: ProviderPreset[] = [
  // Cloud (gateways, tunnels, Colab)
  { id: '9router', name: '9router', kind: 'openai', url: 'http://localhost:20128/v1', category: 'cloud', desc: 'Local gateway to cloud models', genericIcon: true, localPorts: ['20128'] },
  { id: 'colab', name: 'Google Colab', kind: 'openai', url: '', category: 'cloud', desc: 'Colab / tunnel endpoint', placeholderUrl: 'https://xxxx.trycloudflare.com/v1' },
  // Local
  { id: 'llamacpp', name: 'llama.cpp', kind: 'llamacpp', url: '', category: 'local', desc: 'Managed by this app', tag: 'Built-in · llama.cpp' },
  { id: 'sdcpp', name: 'stable-diffusion.cpp', kind: 'sdcpp', url: '', category: 'local', desc: 'Pictures and videos', tag: 'Built-in · sd.cpp' },
  { id: 'ollama', name: 'Ollama', kind: 'openai', url: 'http://localhost:11434/v1', category: 'local', desc: 'Local Ollama server', localPorts: ['11434'], tag: 'OpenAI API' },
  { id: 'lmstudio', name: 'LM Studio', kind: 'openai', url: 'http://localhost:1234/v1', category: 'local', desc: 'Local LM Studio', localPorts: ['1234'], tag: 'OpenAI API' },
  // Paid / API Key
  { id: 'gemini', name: 'Google Gemini', kind: 'gemini', url: 'https://generativelanguage.googleapis.com', keys: 'https://aistudio.google.com/apikey', category: 'paid', desc: 'Google SDK', hosts: ['generativelanguage.googleapis.com'] },
  { id: 'openai', name: 'OpenAI', kind: 'openai', url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys', category: 'paid', desc: 'GPT, o-series', hosts: ['api.openai.com'] },
  { id: 'anthropic', name: 'Anthropic Claude', kind: 'anthropic', url: 'https://api.anthropic.com', keys: 'https://platform.claude.com/settings/keys', category: 'paid', desc: 'Messages API', hosts: ['api.anthropic.com'] },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openai', url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/keys', category: 'paid', desc: 'Multi-model gateway', hosts: ['openrouter.ai'] },
  { id: 'deepseek', name: 'DeepSeek', kind: 'openai', url: 'https://api.deepseek.com/v1', keys: 'https://platform.deepseek.com/api_keys', category: 'paid', desc: 'DeepSeek API', hosts: ['api.deepseek.com'] },
  { id: 'groq', name: 'Groq', kind: 'openai', url: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys', category: 'paid', desc: 'Fast inference', hosts: ['api.groq.com'] },
  { id: 'xai', name: 'xAI (Grok)', kind: 'openai', url: 'https://api.x.ai/v1', keys: 'https://console.x.ai', category: 'paid', desc: 'Grok models', hosts: ['api.x.ai'] },
  { id: 'mistral', name: 'Mistral', kind: 'openai', url: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys', category: 'paid', desc: 'Mistral AI API', hosts: ['api.mistral.ai'] },
  { id: 'nvidia', name: 'NVIDIA NIM', kind: 'openai', url: 'https://integrate.api.nvidia.com/v1', keys: 'https://build.nvidia.com', category: 'paid', desc: 'NIM cloud endpoints', hosts: ['integrate.api.nvidia.com'] },
];

export const COMPATIBLE_PRESETS: Record<'anthropic' | 'openai' | 'gemini', ProviderPreset> = {
  anthropic: {
    id: 'custom-anthropic',
    name: 'Anthropic Compatible',
    kind: 'anthropic',
    url: 'https://api.anthropic.com',
    placeholderUrl: 'https://your-proxy.example.com',
    category: 'cloud',
    custom: true,
    desc: 'Custom Messages API endpoint',
  },
  openai: {
    id: 'custom-openai',
    name: 'OpenAI Compatible',
    kind: 'openai',
    url: '',
    placeholderUrl: 'https://api.example.com/v1',
    category: 'cloud',
    custom: true,
    desc: 'Custom OpenAI-compatible endpoint',
  },
  gemini: {
    id: 'custom-gemini',
    name: 'Google Compatible',
    kind: 'gemini',
    url: 'https://generativelanguage.googleapis.com',
    placeholderUrl: 'https://your-gemini-proxy.example.com',
    category: 'cloud',
    custom: true,
    desc: 'Custom Google GenAI endpoint',
  },
};

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;

export function matchPreset(p: Pick<Provider, 'name' | 'kind' | 'base_url'>): string | null {
  if (p.kind === 'llamacpp' || p.kind === 'sdcpp') return p.kind;
  try {
    const u = new URL(p.base_url);
    const host = u.hostname.toLowerCase();
    for (const preset of PROVIDER_CATALOG) {
      if (preset.hosts?.includes(host)) return preset.id;
      if (LOOPBACK.test(host) && preset.localPorts?.includes(u.port)) return preset.id;
    }
  } catch {
    // ignore malformed URLs
  }
  if (/colab/i.test(p.name)) return 'colab';
  return null;
}
