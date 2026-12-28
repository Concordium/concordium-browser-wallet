import en from './en';

const da: typeof en = {
    header: '{{dappName}} anmoder om følgende information om dig:',
    accept: 'Godkend',
    reject: 'Afvis',
    displayStatement: {
        requirementsMet: 'Du opfylder kravet',
        requirementsNotMet: 'Du opfylder ikke kravet',
        revealDescription:
            '<1>Vigtigt:</1> {{dappName}} får adgang til alt information der står ovenfor. Du skal kun acceptere at afsløre informationen, hvis du har tillid til servicen og hvis du er bekendt med deres privathedspolitik.',
        revealTooltip: {
            header: 'Afslører information <1 />',
            body: 'Når du afslører information til en tredjepart, kan de beholde denne information. Dette betyder, at du kun bør afsløre information til dem hvis du er bekendt med deres databrugs- samt databeskyttelses-politik.\n\nDu kan læse mere i\n<1>udvikler dokumentationen</1>.',
        },
        secretTooltip: {
            header: 'Zero-knowledge beviser',
            body: 'Zero-knowledge beviser er en måde at bevise noget overfor en service eller dApp, uden at afsløre den underliggende personlige information. Et eksempel kan være, at du beviser at du er over 18 år gammel, uden at bevise din specifikke fødselsdato. Et andet eksempel kan være, at du bor i ét ud af en række lande, uden at afsløre hvilken af disse lande du bor i.\n\nDu kan læse mere i\n<1>udvikler dokumentationen</1>.',
        },
        headers: {
            predicate: 'Zero-knowledge bevis',
            reveal: 'Information der afsløres',
            age: 'Zero-knowledge bevis for alder',
            dob: 'Zero-knowledge bevis for fødselsdato',
            idValidity: 'Zero-knowledge bevis for ID validitet',
            nationality: 'Zero-knowledge bevis for nationalitet',
            residence: 'Zero-knowledge bevis for bopælsland',
            idDocType: 'Zero-knowledge bevis for identitetsdokumenttype',
            idDocIssuer: 'Zero-knowledge bevis for identitetsdokumentudsteder',
        },
        names: {
            age: 'Alder',
            dob: 'Fødslesdato',
            idDocExpiresAt: 'ID udløber',
            idDocIssuedAt: 'ID udstedt',
            nationality: 'Nationalitet',
            countryOfResidence: 'Bopælsland',
            idDocType: 'Dokumenttype',
            idDocIssuer: 'Dokumentudsteder',
        },
        proofs: {
            inSet: 'En af {{values}}',
            notInSet: 'Ingen af {{values}}',
            ageMin: '{{age}} år gammel eller ældre',
            ageMax: '{{age}} år gammel eller yngre',
            ageExact: '{{ age }} år gammel',
            ageBetween: 'Mellem {{ageMin}} og {{ageMax}} år gammel',
            dateAfterIncl: '{{dateString}} eller senere',
            dateBefore: 'Før {{dateString}}',
            dateBetween: 'Mellem {{minDateString}} og {{maxDateString}}',
            nationalityEU: 'EU',
            nationalityNotEU: 'Udenfor EU',
            nationality: '1 af {{n}} lande',
            notNationality: 'Ingen af {{n}} lande',
            docType: '1 af {{n}} typer',
            notDocType: 'Ingen af {{n}} typer',
            docIssuer: '1 af {{n}} udstedere',
            notDocIssuer: 'Ingen af {{n}} udstedere',
        },
        descriptions: {
            dob: 'Dette vil bevise at din fødselsdato er mellem {{minDateString}} og (eksklusiv) {{maxDateString}}',
            idDocIssuedAt:
                'Dette vil bevise at dit ID er udstedt mellem {{minDateString}} og (eksklusiv) {{maxDateString}}',
            idDocExpiresAt:
                'Dette vil bevise at dit ID udløber mellem {{minDateString}} og (eksklusiv) {{maxDateString}}',
            nationality: 'Dette vil bevise at du er statsborger i et af følgende lande:\n{{countryNamesString}}',
            notNationality:
                'Dette vil bevise at du er IKKE statsborger i et af følgende lande:\n{{countryNamesString}}',
            residence: 'Dette vil bevise at dit bopælsland er et af følgende:\n{{countryNamesString}}',
            notResidence: 'Dette vil bevise at dit bopælsland er IKKE et af følgende:\n{{countryNamesString}}',
            docType: 'Dette vil bevise at Typen af dit identitetsdokument er en af følgende:\n{{typeNamesString}}',
            notDocType:
                'Dette vil bevise at Typen af dit identitetsdokument er IKKE en af følgende:\n{{typeNamesString}}',
            docIssuer:
                'Dette vil bevise at Udstederen af dit identitetsdokument er en af følgende:\n{{issuerNamesString}}',
            notDocIssuer:
                'Dette vil bevise at Udstederen af dit identitetsdokument er IKKE en af følgende:\n{{issuerNamesString}}',
            missingAttribute: 'Denne Attribut kan ikke findes på identiteten "{{identityName}}"',
        },
    },
    failedProof: 'Bevis kunne ikke oprettes',
    failedProofReason: 'Bevis kunne ikke oprettes: {{ reason }}',
};

export default da;
