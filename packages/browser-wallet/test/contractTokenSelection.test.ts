import { selectContractToken, tokenQuery } from '@popup/popupX/pages/TokenDetails/selection';

const token = (id: string, contractIndex = '42') => ({ contractIndex, id, metadata: {}, metadataLink: '' });
const one = token('01');
const two = token('02');
const empty = token('');
const query = (id: string) => new URLSearchParams(tokenQuery(id));

it('resolves the selected token across sorting, navigation to raw details and matching IDs in another contract', () => {
    const rows = [one, token('02', '43'), two];
    const selected = selectContractToken(rows, '42', query(two.id));
    expect(selected).toBe(two);
    expect(selectContractToken(rows.reverse(), '42', query(selected!.id))).toBe(two);
});
it('distinguishes the empty token ID from an old link without a token ID', () => {
    expect(selectContractToken([one, empty], '42', query(''))).toBe(empty);
    expect(selectContractToken([one, empty], '42', new URLSearchParams())).toBeUndefined();
    expect(selectContractToken([one], '42', new URLSearchParams())).toBe(one);
});
it('never falls back to the first token for removed, hidden, duplicate-parameter or NFT selections', () => {
    expect(selectContractToken([one], '42', query('02'))).toBeUndefined();
    expect(selectContractToken([one, two], '42', new URLSearchParams('tokenId=01&tokenId=02'))).toBeUndefined();
    expect(selectContractToken([{ ...two, metadata: { isHidden: true } }], '42', query('02'))).toBeUndefined();
    expect(selectContractToken([{ ...two, metadata: { unique: true } }], '42', query('02'))).toBeUndefined();
});
