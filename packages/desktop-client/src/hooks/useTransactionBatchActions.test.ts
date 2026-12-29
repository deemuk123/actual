import { send } from '@actual-app/core/platform/client/connection';
import type { TransactionEntity } from '@actual-app/core/types/models';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { aqlQuery } from '#queries/aqlQuery';

import { useTransactionBatchActions } from './useTransactionBatchActions';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
}));
vi.mock('#queries/aqlQuery', () => ({ aqlQuery: vi.fn() }));
vi.mock('#redux', () => ({ useDispatch: () => vi.fn() }));

const rent: TransactionEntity = {
  id: 'rent',
  account: 'checking',
  date: '2026-11-29',
  amount: -120000,
  payee: 'landlord',
  category: 'housing',
  notes: 'November',
  cleared: true,
  reconciled: true,
  imported_id: 'bank-id',
  imported_payee: 'LANDLORD LTD',
  schedule: 'monthly-rent',
};

async function duplicate(transaction: TransactionEntity) {
  vi.mocked(aqlQuery).mockResolvedValue({
    data: [transaction],
    dependencies: [],
  });
  const { result } = renderHook(() => useTransactionBatchActions());
  await result.current.onBatchDuplicate({ ids: [transaction.id] });

  expect(send).toHaveBeenCalledExactlyOnceWith('transactions-batch-update', {
    added: expect.any(Array),
  });
  const [, changes] = vi.mocked(send).mock.calls[0];
  return (changes as { added: TransactionEntity[] }).added;
}

describe('onBatchDuplicate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('drops the bank and schedule links but keeps the other details', async () => {
    const [copy] = await duplicate(rent);

    expect(copy).toEqual({
      ...rent,
      id: expect.any(String),
      sort_order: expect.any(Number),
      cleared: false,
      reconciled: false,
      imported_id: undefined,
      schedule: undefined,
    });
    expect(copy.id).not.toBe(rent.id);
  });

  it('drops the links on every line of a split', async () => {
    const line = { ...rent, is_child: true, parent_id: rent.id };
    const [parent, ...lines] = await duplicate({
      ...rent,
      is_parent: true,
      subtransactions: [
        { ...line, id: 'line-1', amount: -100000 },
        { ...line, id: 'line-2', amount: -20000 },
      ],
    });

    expect(lines.map(({ amount }) => amount)).toEqual([-100000, -20000]);
    for (const copy of [parent, ...lines]) {
      expect(copy.imported_id).toBeUndefined();
      expect(copy.schedule).toBeUndefined();
    }
    for (const copy of lines) {
      expect(copy.parent_id).toBe(parent.id);
    }
  });
});
