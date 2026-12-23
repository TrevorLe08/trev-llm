import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { ImageIcon, Plus, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { boardsQuery, EMPTY, nameFrom, sendMake, type Board, type Draft, type Options } from '@/components/generation/boards.ts';
import MakeBox, { useOptions } from '@/components/generation/MakeBox.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtDate } from '@/components/layout/OverviewCard.tsx';
import { guard, useStore } from '@/state/store.ts';
import { askNewBoard, newBoard } from '@/state/generations.ts';
import { chatPath } from '@/lib/paths.ts';
import { send } from '@/state/chat.ts';
import { confirmSecretSend, useDestination } from '@/state/privacy.ts';

// Pictures and clips, made straight from a prompt or by the agent, kept on boards.
export default function GenerationPage() {
  const { data: boards = [] } = useQuery(boardsQuery);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [options, setOptions] = useOptions();
  const navigate = useNavigate();
  const { provider, blocked } = useDestination();

  const make = async (o: Options) => {
    if (o.agent) {
      const said = draft.prompt.trim();
      if (blocked) throw new Error(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
      if (!useStore.getState().model) throw new Error('No model selected');
      if (!(await confirmSecretSend(provider, said))) return;
      const { id } = await newBoard(nameFrom(said));
      return void send(undefined, said, [], (chat) => navigate(chatPath(chat, null, null, null, id)), undefined, undefined, undefined, undefined, undefined, undefined, id);
    }
    const b = await newBoard(nameFrom(draft.prompt));
    try {
      await sendMake(b.id, o, draft);
    } catch (e) {
      await api(`/boards/${b.id}`, 'DELETE'); // nothing was made: no empty board is left behind
      throw e;
    }
    navigate(`/generation/${b.id}`);
  };
  const empty = async () => {
    const id = await askNewBoard();
    if (id) navigate(`/generation/${id}`);
  };
  const remove = async (b: Board) => {
    const ok = await ask({ title: 'Delete generation?', description: `"${b.name}" and everything in it will be deleted permanently.`, confirm: 'Delete', destructive: true });
    if (ok !== null) void guard(async () => (await api(`/boards/${b.id}`, 'DELETE'), queryClient.invalidateQueries({ queryKey: ['boards'] })));
  };
  const card = 'relative flex aspect-video w-full items-end overflow-hidden rounded-2xl border bg-muted/40 text-left transition-colors hover:border-ring';

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="mx-auto max-w-6xl space-y-14">
        <div className="mx-auto max-w-2xl space-y-6 pt-[8vh]">
          <h1 className="text-center text-3xl font-semibold tracking-tight">What do you want to make?</h1>
          <MakeBox big draft={draft} setDraft={setDraft} options={options} setOptions={setOptions} onMake={make} agent={options.agent} onAgent={() => setOptions({ ...options, agent: !options.agent })} />
        </div>
        <section className="space-y-4">
          <h2 className="text-sm font-medium text-muted-foreground">Generations</h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4">
            <li>
              <button type="button" onClick={() => void empty()} className={`${card} cursor-pointer`}>
                <span className="flex items-center gap-2 p-4 font-medium">
                  <Plus className="size-5" /> New generation
                </span>
              </button>
            </li>
            {boards.map((b) => (
              <li key={b.id} className="group relative">
                <Link to={`/generation/${b.id}`} className={card}>
                  {b.cover ? <img src={`/api/uploads/${b.cover}`} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" /> : <ImageIcon className="absolute inset-0 m-auto size-8 text-muted-foreground/50" />}
                  <span className={`relative w-full p-4 pt-12 ${b.cover ? 'bg-linear-to-t from-black/75 to-transparent text-white' : ''}`}>
                    <span className="block truncate font-medium">{b.name}</span>
                    <span className="text-xs opacity-75">
                      {fmtDate(b.updated_at)} · {b.items ?? 0} item{b.items === 1 ? '' : 's'}
                    </span>
                  </span>
                </Link>
                <button type="button" onClick={() => void remove(b)} aria-label={`Delete ${b.name}`} title="Delete" className="absolute top-2 right-2 cursor-pointer rounded-lg bg-black/60 p-2 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
