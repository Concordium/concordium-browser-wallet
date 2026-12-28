import React from 'react';
import Page from '@popup/popupX/shared/Page';
import { WalletCredential } from '@shared/storage/types';
import { useParams, useSearchParams } from 'react-router-dom';
import { useFlattenedAccountTokens } from '@popup/pages/Account/Tokens/utils';
import { withSelectedCredential } from '@popup/popupX/shared/utils/hoc';
import { useTranslation } from 'react-i18next';
import Button from '@popup/popupX/shared/Button';
import Copy from '@assets/svgX/copy.svg';
import Card from '@popup/popupX/shared/Card';
import { useCopyToClipboard } from '@popup/popupX/shared/utils/hooks';

import { selectContractToken } from './selection';

type Params = {
    contractIndex: string;
};

function useSelectedToken(credential: WalletCredential) {
    const { contractIndex } = useParams<Params>();
    const [query] = useSearchParams();
    return selectContractToken(useFlattenedAccountTokens(credential), contractIndex ?? '', query);
}

function TokenRaw({ credential }: { credential: WalletCredential }) {
    const { t } = useTranslation('x', { keyPrefix: 'tokenDetails' });
    const token = useSelectedToken(credential);
    const copyToClipboard = useCopyToClipboard();
    if (!token)
        return (
            <Page>
                <Page.Main>
                    <p>{t('unavailable')}</p>
                </Page.Main>
            </Page>
        );
    const { metadata } = token;

    return (
        <Page className="token-raw-x">
            <Page.Top heading={t('rawMetadata')}>
                <Button.Icon icon={<Copy />} onClick={() => copyToClipboard(JSON.stringify(metadata, null, 2))} />
            </Page.Top>
            <Page.Main>
                <Card>
                    {Object.entries(metadata).map(([k, v]) => (
                        <Card.RowDetails key={k} title={k} value={JSON.stringify(v)} />
                    ))}
                </Card>
            </Page.Main>
        </Page>
    );
}

export default withSelectedCredential(TokenRaw);
