import {
  Camera,
  Globe,
  MessageCircle,
  PhoneIncoming,
  Search,
  TrendingUp,
  X,
  type LucideIcon,
} from 'lucide-react';
import { type DragEvent, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { PageHeader } from '../components/PageHeader';
import { money } from '../lib/format';
import '../styles/funnel.css';

/**
 * Funil de vendas (protótipo, só na demonstração): pedido do JP em 08/12/2026, a partir de um
 * print de CRM de mercado. Tudo aqui é de exemplo e vive só nesta aba: nada vai para o servidor.
 * Comportamento de funil de vendas (colunas, arrastar, total e valor no topo), visual da nexo:
 * avatar com iniciais nas cores da marca, sem foto de banco de imagem.
 */

type Channel = 'whatsapp' | 'instagram' | 'ligacao' | 'site';
type Task = { kind: 'hoje' } | { kind: 'atrasada'; days: number } | { kind: 'nenhuma' };

export interface Lead {
  id: string;
  name: string;
  wants: string;
  valueCents: number;
  channel: Channel;
  /** Minutos atrás da última mensagem. */
  agoMin: number;
  lastMessage: string;
  fromClient: boolean;
  tag?: string;
  task: Task;
  stage: string;
}

export const STAGES = [
  { id: 'entrada', name: 'Chegando agora' },
  { id: 'contato', name: 'Primeiro contato' },
  { id: 'conversa', name: 'Conversando' },
  { id: 'proposta', name: 'Proposta enviada' },
  { id: 'negociacao', name: 'Negociação' },
  { id: 'fechou', name: 'Fechou' },
] as const;

const H = 60;
const D = 24 * H;

/** Dados de exemplo (nomes e valores inventados). */
export const SAMPLE_LEADS: Lead[] = [
  {
    id: 'l1',
    name: 'Carla Guimarães',
    wants: 'Curso de extensão de cílios',
    valueCents: 120000,
    channel: 'instagram',
    agoMin: 12,
    lastMessage: 'Oi! Tem turma em janeiro?',
    fromClient: true,
    task: { kind: 'nenhuma' },
    stage: 'entrada',
  },
  {
    id: 'l2',
    name: 'Rafaela Dias',
    wants: 'Cílios para casamento',
    valueCents: 45000,
    channel: 'whatsapp',
    agoMin: 35,
    lastMessage: 'Queria fazer um teste antes do dia',
    fromClient: true,
    task: { kind: 'nenhuma' },
    stage: 'entrada',
  },
  {
    id: 'l3',
    name: 'Lídia Prates',
    wants: 'Pacote de drenagem',
    valueCents: 67500,
    channel: 'whatsapp',
    agoMin: 2 * H,
    lastMessage: 'São quantas sessões?',
    fromClient: true,
    task: { kind: 'nenhuma' },
    stage: 'entrada',
  },
  {
    id: 'l4',
    name: '(15) 9xxxx-3526',
    wants: 'Ligação recebida',
    valueCents: 0,
    channel: 'ligacao',
    agoMin: 3 * H,
    lastMessage: 'Ligação de 1min59s, sem recado',
    fromClient: true,
    task: { kind: 'nenhuma' },
    stage: 'entrada',
  },
  {
    id: 'l5',
    name: 'Isabela Santos',
    wants: 'Brow Therapy, 4 sessões',
    valueCents: 52000,
    channel: 'whatsapp',
    agoMin: D,
    lastMessage: 'Você: Te mandei os horários livres',
    fromClient: false,
    tag: 'Urgente',
    task: { kind: 'nenhuma' },
    stage: 'contato',
  },
  {
    id: 'l6',
    name: 'Ana Kuznets',
    wants: 'Volume híbrido',
    valueCents: 24000,
    channel: 'instagram',
    agoMin: D + 4 * H,
    lastMessage: 'Vou ver com meu marido e te falo',
    fromClient: true,
    task: { kind: 'atrasada', days: 1 },
    stage: 'contato',
  },
  {
    id: 'l7',
    name: 'Taís Guimarães',
    wants: 'Hidragloss, 3 sessões',
    valueCents: 34500,
    channel: 'site',
    agoMin: 2 * D,
    lastMessage: 'Pedido pelo formulário do site',
    fromClient: true,
    tag: 'Cliente fiel',
    task: { kind: 'nenhuma' },
    stage: 'contato',
  },
  {
    id: 'l8',
    name: 'Ângela Jackson',
    wants: 'Curso de lash lifting',
    valueCents: 90000,
    channel: 'whatsapp',
    agoMin: 3 * H,
    lastMessage: 'Dá para parcelar?',
    fromClient: true,
    tag: 'Prioridade',
    task: { kind: 'hoje' },
    stage: 'contato',
  },
  {
    id: 'l9',
    name: 'Joana Eduarda',
    wants: 'Limpeza de pele mensal',
    valueCents: 39000,
    channel: 'whatsapp',
    agoMin: 5 * H,
    lastMessage: 'Você: Posso reservar sexta às 10h?',
    fromClient: false,
    task: { kind: 'atrasada', days: 2 },
    stage: 'conversa',
  },
  {
    id: 'l10',
    name: 'Artur Redes',
    wants: 'Vale-presente de Natal',
    valueCents: 23000,
    channel: 'instagram',
    agoMin: 6 * H,
    lastMessage: 'É para minha esposa, surpresa!',
    fromClient: true,
    tag: 'Prioridade',
    task: { kind: 'hoje' },
    stage: 'conversa',
  },
  {
    id: 'l11',
    name: 'Felipa Verde',
    wants: 'Pacote noiva completo',
    valueCents: 98000,
    channel: 'whatsapp',
    agoMin: D,
    lastMessage: 'Somos 3 madrinhas também',
    fromClient: true,
    tag: 'Cliente fiel',
    task: { kind: 'hoje' },
    stage: 'conversa',
  },
  {
    id: 'l12',
    name: 'Mariana Gomes',
    wants: 'Design de sobrancelha',
    valueCents: 5000,
    channel: 'site',
    agoMin: 2 * D,
    lastMessage: 'Você: Te espero amanhã!',
    fromClient: false,
    task: { kind: 'nenhuma' },
    stage: 'conversa',
  },
  {
    id: 'l13',
    name: 'Beatriz Mondelo',
    wants: 'Curso de extensão de cílios',
    valueCents: 120000,
    channel: 'whatsapp',
    agoMin: D + 2 * H,
    lastMessage: 'Você: Segue a proposta com o material',
    fromClient: false,
    tag: 'Cliente fiel',
    task: { kind: 'nenhuma' },
    stage: 'proposta',
  },
  {
    id: 'l14',
    name: 'Henrique Paes',
    wants: 'Parceria para a barbearia',
    valueCents: 150000,
    channel: 'ligacao',
    agoMin: 3 * D,
    lastMessage: 'Ligação de 12 min',
    fromClient: true,
    tag: 'Prioridade',
    task: { kind: 'hoje' },
    stage: 'proposta',
  },
  {
    id: 'l15',
    name: 'Juliana Kim',
    wants: 'Star Glamour + manutenção',
    valueCents: 38000,
    channel: 'whatsapp',
    agoMin: 4 * H,
    lastMessage: 'Fecha se der para dia 20',
    fromClient: true,
    task: { kind: 'nenhuma' },
    stage: 'negociacao',
  },
  {
    id: 'l16',
    name: 'Fernanda Batista',
    wants: 'Brow Therapy, 4 sessões',
    valueCents: 52000,
    channel: 'instagram',
    agoMin: D,
    lastMessage: 'Você: Consigo um desconto à vista',
    fromClient: false,
    tag: 'Urgente',
    task: { kind: 'hoje' },
    stage: 'negociacao',
  },
  {
    id: 'l17',
    name: 'Emília Paiva',
    wants: 'Curso de lash lifting',
    valueCents: 90000,
    channel: 'whatsapp',
    agoMin: 2 * D,
    lastMessage: 'Paguei o sinal, segue o comprovante',
    fromClient: true,
    tag: 'Cliente fiel',
    task: { kind: 'nenhuma' },
    stage: 'fechou',
  },
  {
    id: 'l18',
    name: 'Carla Alberto',
    wants: 'Pacote de drenagem',
    valueCents: 67500,
    channel: 'site',
    agoMin: 3 * D,
    lastMessage: 'Você: Fechado! Te espero segunda',
    fromClient: false,
    task: { kind: 'nenhuma' },
    stage: 'fechou',
  },
];

const CHANNEL: Record<Channel, { label: string; Icon: LucideIcon }> = {
  whatsapp: { label: 'WhatsApp', Icon: MessageCircle },
  instagram: { label: 'Instagram', Icon: Camera },
  ligacao: { label: 'Ligação', Icon: PhoneIncoming },
  site: { label: 'Site', Icon: Globe },
};

/** Iniciais do nome (até duas). Número de telefone vira o ícone de ligação. */
export function initials(name: string): string {
  if (/\d/.test(name)) return '';
  const words = name
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  const first = words[0]!.charAt(0);
  const last = words.length > 1 ? words[words.length - 1]!.charAt(0) : '';
  return (first + last).toUpperCase();
}

/** Uma das quatro cores da marca para o avatar, sempre a mesma para o mesmo nome. */
function avatarTone(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 4;
}

export function agoLabel(min: number): string {
  if (min < 60) return `há ${min}\u00a0min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)}\u00a0h`;
  const d = Math.floor(min / (24 * 60));
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

function taskLabel(t: Task): string {
  if (t.kind === 'hoje') return 'Tarefa hoje';
  if (t.kind === 'atrasada') return t.days === 1 ? 'Atrasada 1 dia' : `Atrasada ${t.days} dias`;
  return 'Sem tarefa';
}

export function SalesFunnel() {
  const [leads, setLeads] = useState<Lead[]>(SAMPLE_LEADS);
  const [q, setQ] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const term = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      term
        ? leads.filter(
            (l) => l.name.toLowerCase().includes(term) || l.wants.toLowerCase().includes(term),
          )
        : leads,
    [leads, term],
  );
  const total = shown.reduce((s, l) => s + l.valueCents, 0);
  const open = leads.find((l) => l.id === openId) ?? null;

  function move(id: string, stage: string) {
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, stage } : l)));
  }

  return (
    <div className="sf">
      <PageHeader
        Icon={TrendingUp}
        title="Funil de vendas"
        subtitle="Cada pessoa interessada, do primeiro oi até fechar. Arraste o cartão para mudar de etapa."
      >
        <p className="sf__sample">Prévia com dados de exemplo. Nada aqui é de cliente real.</p>
      </PageHeader>

      <div className="sf__bar">
        <label className="sf__search">
          <Search aria-hidden="true" size={18} />
          <span className="sr-only">Buscar no funil</span>
          <input
            type="search"
            placeholder="Buscar por nome ou pelo que a pessoa quer"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <p className="sf__total" data-testid="funil-total">
          <span>{shown.length} contatos</span>
          <strong>{money(total)}</strong>
        </p>
      </div>

      <div className="sf__board">
        {STAGES.map((stage, i) => {
          const items = shown.filter((l) => l.stage === stage.id);
          const sum = items.reduce((s, l) => s + l.valueCents, 0);
          return (
            <section
              key={stage.id}
              className={over === stage.id ? 'sf-col sf-col--over' : 'sf-col'}
              data-tom={i}
              aria-labelledby={`sf-${stage.id}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(stage.id);
              }}
              onDragLeave={() => setOver((o) => (o === stage.id ? null : o))}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || dragging;
                setOver(null);
                setDragging(null);
                if (id) move(id, stage.id);
              }}
            >
              <header className="sf-col__head">
                <h2 id={`sf-${stage.id}`}>{stage.name}</h2>
                <p>
                  <span>{items.length === 1 ? '1 contato' : `${items.length} contatos`}</span>
                  <span aria-hidden="true">·</span>
                  <strong>{money(sum)}</strong>
                </p>
              </header>
              {items.length === 0 ? (
                <p className="sf-col__empty">Arraste um cartão para cá.</p>
              ) : (
                <ul className="sf-col__cards">
                  {items.map((lead) => (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      incoming={stage.id === 'entrada'}
                      dragging={dragging === lead.id}
                      onDrag={(on) => {
                        setDragging(on ? lead.id : null);
                        if (!on) setOver(null);
                      }}
                      onOpen={() => setOpenId(lead.id)}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {open && (
        <LeadPanel
          lead={open}
          onClose={() => setOpenId(null)}
          onMove={(stage) => move(open.id, stage)}
        />
      )}
    </div>
  );
}

function Avatar({ lead, size = 'md' }: { lead: Lead; size?: 'md' | 'lg' }) {
  const ch = CHANNEL[lead.channel];
  const text = initials(lead.name);
  return (
    <span className={`sf-avatar sf-avatar--${size}`} data-tone={avatarTone(lead.name)}>
      {text ? <span aria-hidden="true">{text}</span> : <ch.Icon aria-hidden="true" size={18} />}
      <span className={`sf-avatar__channel sf-avatar__channel--${lead.channel}`}>
        <ch.Icon aria-hidden="true" size={11} strokeWidth={2.5} />
      </span>
    </span>
  );
}

function LeadCard({
  lead,
  incoming,
  dragging,
  onDrag,
  onOpen,
}: {
  lead: Lead;
  incoming: boolean;
  dragging: boolean;
  onDrag: (on: boolean) => void;
  onOpen: () => void;
}) {
  const ch = CHANNEL[lead.channel];
  return (
    <li
      className={dragging ? 'sf-card sf-card--dragging' : 'sf-card'}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', lead.id);
        e.dataTransfer.effectAllowed = 'move';
        onDrag(true);
      }}
      onDragEnd={() => onDrag(false)}
    >
      <Avatar lead={lead} />
      <div className="sf-card__body">
        <p className="sf-card__top">
          <span className="sf-card__name">{lead.name}</span>
          <span className="sf-card__when">{agoLabel(lead.agoMin)}</span>
        </p>
        <button
          type="button"
          className="sf-card__wants"
          onClick={onOpen}
          aria-label={`${lead.wants}, ${lead.name}. Pelo ${ch.label}. Abrir`}
        >
          {lead.wants}
        </button>
        {incoming ? (
          <p className="sf-card__bubble">{lead.lastMessage}</p>
        ) : (
          <>
            <p className="sf-card__last">{lead.lastMessage}</p>
            <p className="sf-card__foot">
              <strong>{lead.valueCents > 0 ? money(lead.valueCents) : 'Sem valor'}</strong>
              {lead.tag && <span className="sf-card__tag">{lead.tag}</span>}
              <span className={`sf-task sf-task--${lead.task.kind}`}>
                {taskLabel(lead.task)}
                <span className="sf-task__dot" aria-hidden="true" />
              </span>
            </p>
          </>
        )}
      </div>
    </li>
  );
}

function LeadPanel({
  lead,
  onClose,
  onMove,
}: {
  lead: Lead;
  onClose: () => void;
  onMove: (stage: string) => void;
}) {
  const ch = CHANNEL[lead.channel];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // No corpo da página: o vidro do painel prende o position: fixed dentro dele.
  return createPortal(
    <div className="sf-panel__backdrop" onClick={onClose}>
      <aside
        className="sf-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sf-panel-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="icon-button sf-panel__close"
          aria-label="Fechar"
          onClick={onClose}
        >
          <X aria-hidden="true" size={20} />
        </button>
        <div className="sf-panel__who">
          <Avatar lead={lead} size="lg" />
          <div>
            <h2 id="sf-panel-title">{lead.name}</h2>
            <p className="muted">
              Chegou pelo {ch.label} · {agoLabel(lead.agoMin)}
            </p>
          </div>
        </div>
        <dl className="sf-panel__facts">
          <div>
            <dt>Quer</dt>
            <dd>{lead.wants}</dd>
          </div>
          <div>
            <dt>Valor</dt>
            <dd>{lead.valueCents > 0 ? money(lead.valueCents) : 'Sem valor'}</dd>
          </div>
          <div>
            <dt>Tarefa</dt>
            <dd>{taskLabel(lead.task)}</dd>
          </div>
          {lead.tag && (
            <div>
              <dt>Etiqueta</dt>
              <dd>{lead.tag}</dd>
            </div>
          )}
        </dl>
        <p className="sf-panel__label">Última mensagem</p>
        <p className={lead.fromClient ? 'sf-panel__msg' : 'sf-panel__msg sf-panel__msg--me'}>
          {lead.lastMessage}
        </p>
        <label className="sf-panel__stage">
          <span>Etapa</span>
          <select value={lead.stage} onChange={(e) => onMove(e.target.value)}>
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          Protótipo: responder, criar tarefa e mandar proposta ainda não funcionam aqui.
        </p>
      </aside>
    </div>,
    document.body,
  );
}
