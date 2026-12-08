import React from 'react';
import { useTranslation } from 'react-i18next';
import { ConsentFormat } from '@shared/utils/consent-context';
import Card from '@popup/popupX/shared/Card';
import Text from '@popup/popupX/shared/Text';

import ConsentMarkdown from './ConsentMarkdown';

type Props = {
    format: ConsentFormat;
    message: string;
    /** Whether the request also asks for statements to be proven. */
    withProofs: boolean;
};

/**
 * Shows the consent message of a verification request exactly as it will be signed: in full, never truncated, and
 * scrollable when long. Plain text keeps all spacing and line breaks.
 */
export default function ConsentMessage({ format, message, withProofs }: Props) {
    const { t } = useTranslation('x', { keyPrefix: 'prompts.verifiablePresentationRequest.consent' });

    return (
        <div className="verifiable-presentation-request__consent">
            {withProofs && <Text.Label>{t('authorisingHeading')}</Text.Label>}
            <Card className="verifiable-presentation-request__consent-message">
                <section aria-label={t('messageLabel')}>
                    {format === 'markdown' ? (
                        <ConsentMarkdown source={message} />
                    ) : (
                        <div className="verifiable-presentation-request__consent-text">{message}</div>
                    )}
                </section>
            </Card>
            <Text.Capture className="verifiable-presentation-request__consent-note">
                {withProofs ? t('noteWithProofs') : t('note')}
            </Text.Capture>
            {withProofs && <Text.Label>{t('proofsHeading')}</Text.Label>}
        </div>
    );
}
