import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { leaveDemo } from './lib/demo/mode';
import { resetDemo } from './lib/demo/server';
import { agoLabel, initials, SAMPLE_LEADS } from './screens/SalesFunnel';

beforeEach(() => {
  resetDemo();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 401 })),
  );
});

afterEach(() => {
  leaveDemo();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('funil de vendas (protótipo da demo)', () => {
  it('iniciais do avatar e tempo da última mensagem', () => {
    expect(initials('Carla Guimarães')).toBe('CG');
    expect(initials('Ângela Jackson')).toBe('ÂJ');
    expect(initials('Ana')).toBe('A');
    expect(initials('(15) 9xxxx-3526')).toBe('');
    expect(agoLabel(12)).toBe('há 12 min');
    expect(agoLabel(180)).toBe('há 3 h');
    expect(agoLabel(24 * 60)).toBe('ontem');
    expect(agoLabel(3 * 24 * 60)).toBe('há 3 dias');
  });

  it('abre pelo link direto, mostra total e valor, e arrastar muda a etapa', async () => {
    window.location.hash = '/demo-funil';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Funil de vendas' })).toBeInTheDocument();
    expect(screen.getByText(/Prévia com dados de exemplo/)).toBeInTheDocument();
    // Sem tour geral por cima no link direto.
    expect(screen.queryByRole('dialog', { name: 'Boas-vindas à demonstração' })).toBeNull();
    const total = SAMPLE_LEADS.reduce((s, l) => s + l.valueCents, 0) / 100;
    expect(screen.getByTestId('funil-total')).toHaveTextContent(`${SAMPLE_LEADS.length} contatos`);
    expect(screen.getByTestId('funil-total').textContent?.replace(/\s/g, ' ')).toContain(
      total.toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
    );

    const fechou = screen.getByRole('region', { name: 'Fechou' });
    expect(within(fechou).getAllByRole('listitem')).toHaveLength(2);

    const card = screen
      .getByRole('button', { name: /^Vale-presente de Natal, Artur Redes/ })
      .closest('li')!;
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? '',
      effectAllowed: 'all',
    };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(fechou, { dataTransfer });
    await waitFor(() => expect(within(fechou).getAllByRole('listitem')).toHaveLength(3));
  });

  it('o cartão abre o painel do contato e a etapa muda por lá', async () => {
    window.location.hash = '/demo-funil';
    const user = userEvent.setup();
    render(<App />);
    await user.click(
      await screen.findByRole('button', { name: /^Pacote noiva completo, Felipa Verde/ }),
    );
    const panel = screen.getByRole('dialog', { name: 'Felipa Verde' });
    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Etapa' }), 'Negociação');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Felipa Verde' })).toBeNull();
    const neg = screen.getByRole('region', { name: 'Negociação' });
    expect(within(neg).getByText('Felipa Verde')).toBeInTheDocument();
  });

  it('fora da demo o funil de vendas não aparece no menu', async () => {
    leaveDemo();
    window.location.hash = '/hoje';
    render(<App />);
    await waitFor(() => expect(screen.queryByText('Funil de vendas')).toBeNull());
  });
});
