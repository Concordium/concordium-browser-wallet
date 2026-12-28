import { updateSelection } from '@popup/popupX/pages/prompts/ConnectAccount/selection';

describe('Connect accounts selection', () => {
    it('removes only the unchecked address and preserves the order of the other selections', () => {
        const previous = ['A', 'B', 'C'];
        expect(updateSelection(previous, 'B', false)).toEqual(['A', 'C']);
        expect(previous).toEqual(['A', 'B', 'C']);
    });

    it('allows an empty selection after unchecking the last account', () => {
        expect(updateSelection(['A'], 'A', false)).toEqual([]);
    });

    it('uses the latest selection and never adds the same address twice', () => {
        const first = updateSelection([], 'A', true);
        const both = updateSelection(first, 'B', true);
        expect(updateSelection(both, 'A', true)).toEqual(['A', 'B']);
        expect(updateSelection(updateSelection(both, 'B', false), 'B', true)).toEqual(['A', 'B']);
    });
});
