import React, { useState } from 'react';
import { useAtomValue } from 'jotai';
import { generatePath, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Page from '@popup/popupX/shared/Page';
import Text from '@popup/popupX/shared/Text';
import Card from '@popup/popupX/shared/Card';
import Button from '@popup/popupX/shared/Button';
import { Input } from '@popup/popupX/shared/Form/Input';
import { storedAllowlistAtom } from '@popup/store/account';
import { useCurrentOpenTabUrl } from '@popup/shared/utils/tabs';
import { absoluteRoutes } from '@popup/popupX/constants/routes';
import { visibleOrigins } from './origins';

function ConnectedSites() {
    const { t } = useTranslation('x', { keyPrefix: 'connectedSites' });
    const nav = useNavigate();
    const { loading, value } = useAtomValue(storedAllowlistAtom);
    const current = useCurrentOpenTabUrl();
    const [search, setSearch] = useState('');
    const origins = Object.keys(value ?? {});
    const matches = visibleOrigins(origins, search, current);
    const navToEdit = (serviceName: string) =>
        nav(
            generatePath(absoluteRoutes.settings.accounts.connectedSites.edit.path, {
                serviceName: encodeURIComponent(serviceName),
            })
        );

    return (
        <Page className="connected-sites-x">
            <Page.Top heading={t('connectedSites')} />
            <Page.Main>
                {!loading && origins.length > 0 && (
                    <Input
                        type="search"
                        label={t('search')}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                )}
                {!loading && matches.length === 0 && (
                    <Text.MainRegular>{t(origins.length ? 'noMatches' : 'noConnectedSites')}</Text.MainRegular>
                )}
                {!loading && matches.length > 0 && (
                    <Card>
                        {matches.map((origin) => (
                            <Card.Row key={origin}>
                                <div className="site-origin">
                                    {origin === current && <Text.Capture>{t('currentSite')}</Text.Capture>}
                                    <Text.MainRegular>{origin}</Text.MainRegular>
                                </div>
                                <Button.Main
                                    size="small"
                                    variant="secondary"
                                    label={t('edit')}
                                    onClick={() => navToEdit(origin)}
                                />
                            </Card.Row>
                        ))}
                    </Card>
                )}
            </Page.Main>
        </Page>
    );
}

export default ConnectedSites;
