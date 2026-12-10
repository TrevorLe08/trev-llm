import { Sparkles } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { AUTO, loadModels, pickable, setModel, useCurrentProvider, useModels } from '@/state/models.ts';
import ModelDropdown from '@/components/models/ModelDropdown.tsx';
import { fromModelInfo } from '@/lib/model-options.ts';

// The model, in the chat box (as Gemini and Antigravity have it): "<icon> DeepSeek V4.1 Flash". It opens a search over
// the provider's models, Auto first, then the starred ones. The effort is its own button (EffortPicker.tsx).
export default function ModelPicker() {
  const model = useStore((s) => s.model);
  const busy = useStore((s) => !!s.streaming);
  const provider = useCurrentProvider();
  const { models, error, loading } = useModels();
  const options = pickable(models, model).map(fromModelInfo);
  const hideAuto = provider?.category === 'paid' && !!provider.guard && !provider.guard.unrestricted && provider.guard.manualOnly;

  return (
    <ModelDropdown
      variant="pill"
      options={options}
      value={model}
      onChange={setModel}
      disabled={busy}
      loading={loading}
      error={error}
      onReload={() => void loadModels()}
      placeholder="Pick a model"
      ariaLabel="Model"
      title={busy ? 'The model can be changed once this reply is done' : `${model === AUTO ? 'Auto' : model}: change the model`}
      special={
        hideAuto
          ? undefined
          : {
              value: AUTO,
              label: 'Auto',
              description: 'picks a model',
              icon: <Sparkles className="size-4 shrink-0 text-primary" />,
            }
      }
    />
  );
}
