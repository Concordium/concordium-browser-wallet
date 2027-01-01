import React from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { encryptedSeedPhraseAtom } from '@popup/store/settings';
import { decrypt } from '@shared/utils/crypto';
import { MemoryStoreKeys, useSetMemoryStore } from '@popup/shared/utils/background-storage-helpers';
import Page from '@popup/popupX/shared/Page';
import Text from '@popup/popupX/shared/Text';
import Button from '@popup/popupX/shared/Button';
import FormPassword from '@popup/popupX/shared/Form/Password';
import Form from '@popup/popupX/shared/Form/Form';
import { useForm } from '@popup/shared/Form';

type FormValues = {
    currentPasscode: string;
};

export type PasswordProtectConfigType = {
    headingText: string;
    pageInfoText: string;
    submitText: string;
};

type PasswordProtectProps = {
    setPasswordConfirmed: (passwordConfirmed: boolean) => void;
    config: PasswordProtectConfigType;
};

export default function PasswordProtect({
    setPasswordConfirmed,
    config: { headingText, pageInfoText, submitText },
}: PasswordProtectProps) {
    const { t: tPasscode } = useTranslation('x', { keyPrefix: 'sharedX.form.password' });
    const setPasscodeInSession = useSetMemoryStore(MemoryStoreKeys.Passcode);
    const encryptedSeedPhrase = useAtomValue(encryptedSeedPhraseAtom);
    const form = useForm<FormValues>();

    const handleSubmit = async ({ currentPasscode }: FormValues) => {
        if (!encryptedSeedPhrase.value) return;
        try {
            // The seed phrase decides. Chrome clears the passcode in the session when it stops an idle background.
            await decrypt(encryptedSeedPhrase.value, currentPasscode);
        } catch {
            form.setError('currentPasscode', { message: tPasscode('incorrectPasscode') });
            return;
        }
        await setPasscodeInSession(currentPasscode);
        setPasswordConfirmed(true);
    };

    return (
        <Page className="confirm-password-x">
            <Page.Top heading={headingText} />
            <Page.Main>
                <Text.MainRegular>{pageInfoText}</Text.MainRegular>
                <Form id="confirm-password-form" onSubmit={handleSubmit} formMethods={form}>
                    {(f) => {
                        return (
                            <FormPassword
                                control={f.control}
                                name="currentPasscode"
                                label={tPasscode('currentPasscode')}
                                className="m-t-10"
                                rules={{
                                    required: tPasscode('passcodeRequired'),
                                }}
                            />
                        );
                    }}
                </Form>
            </Page.Main>
            <Page.Footer>
                <Button.Main
                    form="confirm-password-form"
                    type="submit"
                    label={submitText}
                    disabled={form.formState.isSubmitting}
                />
            </Page.Footer>
        </Page>
    );
}
