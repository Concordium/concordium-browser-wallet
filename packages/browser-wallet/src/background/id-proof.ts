import { getIdProof, IdProofInput, IdProofOutput, verifyIdstatement } from '@concordium/web-sdk';
import { BackgroundResponseStatus, ProofBackgroundResponse } from '@shared/utils/types';
import { ExtensionMessageHandler, MessageStatusWrapper } from '@messaging';
import { isHex } from 'wallet-common-helpers';
import { checkIdAlternatives } from './proof-alternatives';
import { RunCondition } from './window-management';

async function createIdProof(input: IdProofInput): Promise<ProofBackgroundResponse<IdProofOutput>> {
    const proof = getIdProof(input);
    return {
        status: BackgroundResponseStatus.Success,
        proof,
    };
}

export const createIdProofHandler: ExtensionMessageHandler = (msg, _sender, respond) => {
    createIdProof(msg.payload)
        .then(respond)
        .catch((e) => respond({ status: BackgroundResponseStatus.Error, error: e.toString() }));
    return true;
};

/**
 * Validate the full ID request after the existing account permission check.
 */
export const runIfValidProof: RunCondition<MessageStatusWrapper<undefined>> = async (msg) => {
    if (typeof msg.payload.challenge !== 'string' || !isHex(msg.payload.challenge)) {
        return {
            run: false,
            response: { success: false, message: `Challenge is invalid, it should be a HEX encoded string` },
        };
    }
    try {
        if (msg.payload.anyOf !== undefined) {
            if (msg.payload.statement !== undefined) {
                throw new Error('Ambiguous ID proof request');
            }
            checkIdAlternatives(msg.payload.anyOf);
        } else {
            verifyIdstatement(msg.payload.statement);
        }
        return { run: true };
    } catch (e) {
        return {
            run: false,
            response: { success: false, message: `Id statement is not well-formed: ${(e as Error).message}` },
        };
    }
};
