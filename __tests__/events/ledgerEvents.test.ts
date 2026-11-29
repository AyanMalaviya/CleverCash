import { emitLedgerChange, subscribeLedgerChange } from '../../src/events/ledgerEvents';

describe('ledgerEvents pub/sub domain bus', () => {
    it('notifies only subscribers watching matching domains or all', () => {
        const txListener = jest.fn();
        const acctListener = jest.fn();
        const allListener = jest.fn();

        const unsubTx = subscribeLedgerChange('transactions', txListener);
        const unsubAcct = subscribeLedgerChange(['accounts', 'budgets'], acctListener);
        const unsubAll = subscribeLedgerChange('all', allListener);

        emitLedgerChange('transactions');
        expect(txListener).toHaveBeenCalledTimes(1);
        expect(acctListener).not.toHaveBeenCalled();
        expect(allListener).toHaveBeenCalledTimes(1);

        emitLedgerChange(['accounts', 'activity']);
        expect(txListener).toHaveBeenCalledTimes(1);
        expect(acctListener).toHaveBeenCalledTimes(1);
        expect(allListener).toHaveBeenCalledTimes(2);

        unsubTx();
        unsubAcct();
        unsubAll();

        emitLedgerChange('all');
        expect(txListener).toHaveBeenCalledTimes(1);
        expect(acctListener).toHaveBeenCalledTimes(1);
        expect(allListener).toHaveBeenCalledTimes(2);
    });
});
