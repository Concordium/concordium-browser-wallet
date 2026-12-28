import JSONBigInt from 'json-bigint';
import type { VerifiableCredential } from '@shared/storage/types';
import type { ExportFormat, VerifiableCredentialExport } from './utils';

function record(value: unknown) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown) {
    return typeof value === 'string' && value.length > 0;
}

export function parseBackup(plaintext: string, environment: string): VerifiableCredentialExport {
    // Only credential attributes require arbitrary-precision integers. Browser storage also
    // holds ordinary JSON schema/metadata documents, where bigint is not serializable.
    const backup: ExportFormat = JSON.parse(plaintext);
    if (
        backup.type !== 'concordium-browser-wallet-verifiable-credentials' ||
        backup.v !== 0 ||
        backup.environment !== environment ||
        !record(backup.value)
    )
        throw Error('Invalid backup or network');
    const { schemas, metadata } = backup.value;
    if (
        !Array.isArray(backup.value.verifiableCredentials) ||
        !record(schemas) ||
        !record(metadata) ||
        Object.values(schemas).some(
            (s) => !record(s?.properties?.credentialSubject?.properties?.attributes?.properties)
        ) ||
        Object.values(metadata).some((m) => !text(m?.title))
    )
        throw Error('Invalid backup contents');

    const exact: ExportFormat = JSONBigInt({ alwaysParseAsBig: true, useNativeBigInt: true }).parse(plaintext);
    const verifiableCredentials = exact.value.verifiableCredentials.map((vc, i) => {
        const index = backup.value.verifiableCredentials[i]?.index;
        if (
            !Number.isSafeInteger(index) ||
            index < 0 ||
            typeof vc.id !== 'string' ||
            !/^did:ccd:(mainnet|testnet):sci:\d+:\d+\/credentialEntry\/[a-f0-9]+$/i.test(vc.id) ||
            !vc.id.startsWith(`did:ccd:${environment}:`) ||
            !text(vc.issuer) ||
            !text(vc.signature) ||
            !record(vc.randomness) ||
            !text(vc.credentialSubject?.id) ||
            !record(vc.credentialSubject?.attributes) ||
            !text(vc.credentialSchema?.id) ||
            !text(vc.metadataUrl) ||
            !Array.isArray(vc.type)
        )
            throw Error('Invalid credential');
        return { ...vc, index };
    });
    return { verifiableCredentials, schemas, metadata };
}

export async function mergeBackups(
    existing: VerifiableCredentialExport,
    backups: VerifiableCredentialExport[],
    save: (value: VerifiableCredentialExport) => Promise<void>
) {
    const { verifiableCredentials } = existing;
    const seen = new Set(verifiableCredentials.map((c) => c.id));
    const added: VerifiableCredential[] = [];
    let { schemas, metadata } = existing;
    for (const backup of backups) {
        // Existing entries take precedence. Within the batch, keep the first copy of each ID.
        schemas = { ...backup.schemas, ...schemas };
        metadata = { ...backup.metadata, ...metadata };
        for (const credential of backup.verifiableCredentials) {
            if (!seen.has(credential.id)) {
                seen.add(credential.id);
                added.push(credential);
            }
        }
    }
    if (
        added.some(
            (c) =>
                !Object.prototype.hasOwnProperty.call(schemas, c.credentialSchema.id) ||
                !Object.prototype.hasOwnProperty.call(metadata, c.metadataUrl)
        )
    )
        throw Error('Missing credential data');
    await save({ verifiableCredentials: [...verifiableCredentials, ...added], schemas, metadata });
    return added;
}
