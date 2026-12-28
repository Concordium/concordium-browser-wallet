import React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { relativeRoutes, absoluteRoutes, sendFundsRoute } from '@popup/popupX/constants/routes';
import Page from '@popup/popupX/shared/Page';
import Text from '@popup/popupX/shared/Text';
import Button from '@popup/popupX/shared/Button';
import { useTranslation } from 'react-i18next';
import Card from '@popup/popupX/shared/Card';
import Label from '@popup/popupX/shared/Label';
import { withSelectedCredential } from '@popup/popupX/shared/utils/hoc';
import { useFlattenedAccountTokens } from '@popup/pages/Account/Tokens/utils';
import { contractBalancesFamily, removeTokenFromCurrentAccountAtom } from '@popup/store/token';
import { useAtomValue } from 'jotai';
import { addThousandSeparators, integerToFractional, pipe } from 'wallet-common-helpers';
import { getMetadataDecimals, trunctateSymbol } from '@shared/utils/token-helpers';
import { useUpdateAtom } from 'jotai/utils';
import { WalletCredential } from '@shared/storage/types';
import ArrowUp from '@assets/svgX/UiKit/Arrows/arrow-up.svg';
import ArrowDown from '@assets/svgX/UiKit/Arrows/arrow-down.svg';
import Clock from '@assets/svgX/UiKit/MenuNavigation/clock-activity-history-time.svg';
import Notebook from '@assets/svgX/notebook.svg';
import Eye from '@assets/svgX/eye-slash.svg';
import Cis2 from '@assets/svgX/coin-crypto-cis-2.svg';
import { AccountAddress, ContractAddress } from '@concordium/web-sdk';
import Img from '@popup/shared/Img';
import { SendFundsLocationState } from '../SendFunds/SendFunds';

import { selectContractToken, tokenQuery } from './selection';

const SUB_INDEX = '0';

type Params = {
    contractIndex: string;
};

function TokenDetails({ credential }: { credential: WalletCredential }) {
    const { t } = useTranslation('x', { keyPrefix: 'tokenDetails' });

    const { contractIndex = '' } = useParams<Params>();
    const [query] = useSearchParams();
    const tokenDetails = selectContractToken(useFlattenedAccountTokens(credential), contractIndex, query);

    const balancesAtom = contractBalancesFamily(credential?.address ?? '', contractIndex);
    const balances = useAtomValue(balancesAtom);
    const remove = useUpdateAtom(removeTokenFromCurrentAccountAtom);

    const nav = useNavigate();
    if (!tokenDetails)
        return (
            <Page>
                <Page.Main>
                    <Text.Main>{t('unavailable')}</Text.Main>
                </Page.Main>
            </Page>
        );
    const { id, metadata } = tokenDetails;
    const balance = balances[id];
    const renderBalance = pipe(integerToFractional(getMetadataDecimals(metadata)), addThousandSeparators);
    const navToSend = () =>
        nav(sendFundsRoute(AccountAddress.fromBase58(credential.address)), {
            state: {
                tokenType: 'cis2',
                tokenAddress: { id, contract: ContractAddress.create(BigInt(contractIndex), 0) },
            } as SendFundsLocationState,
        });
    const navToReceive = () => nav(absoluteRoutes.home.receive.path);
    const navToTransactionLog = () =>
        nav(absoluteRoutes.home.transactionLog.path.replace(':account', credential.address));
    const navToRaw = () => nav({ pathname: relativeRoutes.home.token.details.raw.path, search: tokenQuery(id) });
    const removeToken = () => {
        remove({ contractIndex, tokenId: id });
        nav(-1);
    };

    return (
        <Page className="token-details-x">
            <Page.Main>
                <Text.DynamicSize baseFontSize={32} baseTextLength={17} className="heading_big">
                    {renderBalance(balance)} {trunctateSymbol(metadata.symbol || '')}
                </Text.DynamicSize>
                <div className="token-details-x__action-buttons">
                    <Button.IconTile
                        icon={<ArrowDown />}
                        label={t('receive')}
                        onClick={() => navToReceive()}
                        className="receive"
                    />
                    <Button.IconTile
                        icon={<ArrowUp />}
                        label={t('send')}
                        onClick={() => navToSend()}
                        className="send"
                    />
                    <Button.IconTile icon={<Clock />} label={t('activity')} onClick={() => navToTransactionLog()} />
                </div>
                <Card>
                    <div className="token-details-x__token">
                        <Img
                            className="token-icon"
                            src={metadata.thumbnail?.url || ''}
                            alt={metadata.symbol}
                            withDefaults
                        />
                        <Text.Main>{metadata.name}</Text.Main>
                    </div>
                    <div className="token-details-x__labels">
                        <Label icon={<Cis2 />} text={t('cis2Token')} color="grey" />
                    </div>
                    <Card.RowDetails title={t('description')} value={metadata.description} />
                    <Card.RowDetails title={t('decimals')} value={`0 - ${metadata.decimals}`} />
                    {id && <Card.RowDetails title={t('tokenId')} value={id} />}
                    <Card.RowDetails title={t('indexSubindex')} value={`${contractIndex}, ${SUB_INDEX}`} />
                </Card>
                <Button.IconText icon={<Notebook />} label={t('showRawMetadata')} onClick={navToRaw} />
                <Button.IconText icon={<Eye />} label={t('hideToken')} onClick={removeToken} />
            </Page.Main>
        </Page>
    );
}

export default withSelectedCredential(TokenDetails);
