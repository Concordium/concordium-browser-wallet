import { normalizeTokenAmount, parseTokenAmount } from '@popup/popupX/shared/utils/helpers';

it.each([
    '1,50',
    '1,5',
    '1,2,3',
    '12,34.56',
    '1.2,34',
    '1.234,56',
    '1.2.3',
    '1,',
    ',1',
    '1.',
    '.',
    '01',
    '1e3',
    '0x10',
    '+1',
    '-1',
    ' 1',
    '1 ',
    '',
])('rejects "%s" both in the form and when building a transfer', (value) => {
    expect(normalizeTokenAmount(value, 6)).toBeUndefined();
    expect(() => parseTokenAmount(value, 6)).toThrow('Invalid token amount');
});

it.each([
    { value: '1,250.50', decimals: 2, normalized: '1250.50', units: 125050n },
    { value: '1.50', decimals: 6, normalized: '1.50', units: 1500000n },
    { value: '0.000001', decimals: 6, normalized: '0.000001', units: 1n },
    { value: '2,000,000', decimals: 0, normalized: '2000000', units: 2000000n },
    { value: '9007199254740993.01', decimals: 2, normalized: '9007199254740993.01', units: 900719925474099301n },
    { value: '0', decimals: 0, normalized: '0', units: 0n },
])(
    'parses $value at precision $decimals without floating-point conversion',
    ({ value, decimals, normalized, units }) => {
        expect(normalizeTokenAmount(value, decimals)).toBe(normalized);
        expect(parseTokenAmount(value, decimals)).toBe(units);
    }
);

it.each([
    { value: '1.00', decimals: 0 },
    { value: '0.001', decimals: 2 },
    { value: '1.0000000', decimals: 6 },
])('refuses excess digits in $value at precision $decimals', ({ value, decimals }) => {
    expect(normalizeTokenAmount(value, decimals)).toBeUndefined();
    expect(() => parseTokenAmount(value, decimals)).toThrow();
});
