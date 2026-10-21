import { Bot } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { modelsQuery } from '@/api/queries.ts';
import gemma from '@lobehub/icons-static-svg/icons/gemma-color.svg?raw';
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?raw';
import google from '@lobehub/icons-static-svg/icons/google-color.svg?raw';
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?raw';
import anthropic from '@lobehub/icons-static-svg/icons/anthropic.svg?raw';
import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw';
import meta from '@lobehub/icons-static-svg/icons/meta-color.svg?raw';
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg?raw';
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?raw';
import mistral from '@lobehub/icons-static-svg/icons/mistral-color.svg?raw';
import grok from '@lobehub/icons-static-svg/icons/grok.svg?raw';
import xai from '@lobehub/icons-static-svg/icons/xai.svg?raw';
import nvidia from '@lobehub/icons-static-svg/icons/nvidia-color.svg?raw';
import microsoft from '@lobehub/icons-static-svg/icons/microsoft-color.svg?raw';
import kimi from '@lobehub/icons-static-svg/icons/kimi-color.svg?raw';
import minimax from '@lobehub/icons-static-svg/icons/minimax-color.svg?raw';
import zhipu from '@lobehub/icons-static-svg/icons/zhipu-color.svg?raw';
import zai from '@lobehub/icons-static-svg/icons/zai.svg?raw';
import longcat from '@lobehub/icons-static-svg/icons/longcat-color.svg?raw';
import doubao from '@lobehub/icons-static-svg/icons/doubao-color.svg?raw';
import hunyuan from '@lobehub/icons-static-svg/icons/hunyuan-color.svg?raw';
import cohere from '@lobehub/icons-static-svg/icons/cohere-color.svg?raw';
import perplexity from '@lobehub/icons-static-svg/icons/perplexity-color.svg?raw';
import stepfun from '@lobehub/icons-static-svg/icons/stepfun-color.svg?raw';
import baichuan from '@lobehub/icons-static-svg/icons/baichuan-color.svg?raw';
import internlm from '@lobehub/icons-static-svg/icons/internlm-color.svg?raw';
import nova from '@lobehub/icons-static-svg/icons/nova-color.svg?raw';
import huggingface from '@lobehub/icons-static-svg/icons/huggingface-color.svg?raw';
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg?raw';
import lmstudio from '@lobehub/icons-static-svg/icons/lmstudio.svg?raw';
import openrouter from '@lobehub/icons-static-svg/icons/openrouter-color.svg?raw';
import groq from '@lobehub/icons-static-svg/icons/groq.svg?raw';
import { iconFor, providerIconFor, type Icon, type LogoKey } from '@/lib/model-icons.ts';
import type { Provider } from '@/types.ts';
import { cn } from '@/lib/utils';

// Each logo is a small SVG (1-3 KB) built into the app; single-colour ones use currentColor, so they follow the theme.
const SVG: Record<LogoKey, string> = { gemma, gemini, google, claude, anthropic, openai, meta, qwen, deepseek, mistral, grok, xai, nvidia, microsoft, kimi, minimax, zhipu, zai, longcat, doubao, hunyuan, cohere, perplexity, stepfun, baichuan, internlm, nova, huggingface, ollama, lmstudio, openrouter, groq };

// An icon already worked out (iconFor / providerIconFor): the logo, the emoji, or a robot for null. Sized by className.
export function IconView({ icon: i, className }: { icon: Icon | null; className?: string }) {
  if (!i) return <Bot className={cn('shrink-0 text-muted-foreground', className)} aria-hidden />;
  if ('emoji' in i)
    // drawn in an SVG so it scales with the box like the logos do
    return (
      <svg viewBox="0 0 24 24" className={cn('shrink-0 overflow-visible', className)} aria-hidden>
        <text x="12" y="13" fontSize="20" textAnchor="middle" dominantBaseline="central">
          {i.emoji}
        </text>
      </svg>
    );
  // trusted markup: the SVG files of an installed package, never user input
  return <span className={cn('inline-flex shrink-0 [&>svg]:size-full', className)} aria-hidden dangerouslySetInnerHTML={{ __html: SVG[i.logo] }} />;
}

// A model's icon: the one the user picked, else the logo its name suggests, else a robot.
export default function ModelIcon({ model, icon, className }: { model: string; icon?: string | null; className?: string }) {
  return <IconView icon={iconFor(model, icon)} className={className} />;
}

// The icon of a model of any one provider (not only the one the page is on): the one picked on the Models page, else
// the logo its name suggests.
export function ProviderModelIcon({ providerId, model, className }: { providerId?: string; model: string; className?: string }) {
  const picked = useQuery(modelsQuery(providerId ?? '')).data?.find((m) => m.id === model)?.icon;
  return <ModelIcon model={model} icon={picked} className={className} />;
}

// A provider's icon: the one the user picked, else from its name and address, else a robot.
export function ProviderIcon({ provider, className }: { provider: Pick<Provider, 'name' | 'base_url' | 'kind' | 'icon'>; className?: string }) {
  return <IconView icon={providerIconFor(provider, provider.icon)} className={className} />;
}
