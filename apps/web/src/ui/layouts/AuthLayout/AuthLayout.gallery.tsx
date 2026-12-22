import { defineGallery, GalleryColumn, GallerySection } from '../../gallery/index.ts';
import { Banner } from '../../primitives/Banner/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Checkbox } from '../../primitives/Checkbox/index.ts';
import { FormField } from '../../primitives/FormField/index.ts';
import { Input } from '../../primitives/Input/index.ts';
import {
  AuthForm,
  AuthInvite,
  AuthLayout,
  AuthRow,
  authCodeClass,
  authSubmitClass,
} from './AuthLayout.tsx';

// Each card sits in a frame of its own: AuthLayout is a whole page, `min-h-0` lets it be as high
// as its content here. `alt` links are plain text actions (the app passes router links).
const frame = 'min-h-0 rounded-panel border-hairline border-line py-8';
const brand = <a href="#anmelden">BillJack</a>;
const meta = <span>billjack.example</span>;
const noop = () => undefined;

function Gallery() {
  return (
    <>
      <GallerySection title="Anmelden">
        <GalleryColumn className="gap-8">
          <AuthLayout
            className={frame}
            brand={brand}
            meta={meta}
            title="Anmelden"
            alt="Danach fragen wir nach dem Code aus deiner Authenticator-App."
          >
            <AuthForm onSubmit={noop}>
              <FormField label="E-Mail-Adresse">
                <Input
                  type="email"
                  autoComplete="username"
                  defaultValue="jana@nordlicht-webstudio.example"
                />
              </FormField>
              <FormField
                label="Passwort"
                aside={
                  <Button variant="link" asChild>
                    <a href="#passwort-vergessen">Passwort vergessen?</a>
                  </Button>
                }
              >
                <Input
                  type="password"
                  autoComplete="current-password"
                  defaultValue="geheim-und-lang-2027"
                />
              </FormField>
              <Button type="submit" variant="primary" shortcut="↵" className={authSubmitClass}>
                Anmelden
              </Button>
            </AuthForm>
          </AuthLayout>
          <AuthLayout className={frame} brand={brand} meta={meta} title="Anmelden">
            <Banner
              variant="inline"
              tone="critical"
              title="Zu viele Versuche – bitte warte 4:52 Minuten"
            >
              Mit jedem weiteren Fehlversuch wird die Wartezeit länger.
            </Banner>
            <AuthForm onSubmit={noop}>
              <FormField label="E-Mail-Adresse" disabled>
                <Input type="email" defaultValue="jana@nordlicht-webstudio.example" />
              </FormField>
              <FormField label="Passwort" disabled>
                <Input type="password" />
              </FormField>
              <Button type="submit" variant="primary" disabled className={authSubmitClass}>
                Wieder möglich in 4:52
              </Button>
            </AuthForm>
          </AuthLayout>
        </GalleryColumn>
      </GallerySection>

      <GallerySection title="Code · lead und alt">
        <AuthLayout
          className={frame}
          brand={brand}
          meta={meta}
          title="Code eingeben"
          lead="Öffne deine Authenticator-App und gib den 6-stelligen Code für BillJack ein."
          alt={
            <>
              Kein Zugriff auf die App?{' '}
              <Button variant="link" asChild>
                <a href="#wiederherstellung">Wiederherstellungscode verwenden</a>
              </Button>
            </>
          }
        >
          <AuthForm onSubmit={noop}>
            <FormField
              label="Code"
              hint="Der Code wechselt alle 30 Sekunden."
              className={authCodeClass}
            >
              <Input inputMode="numeric" autoComplete="one-time-code" defaultValue="418 273" />
            </FormField>
            <Button type="submit" variant="primary" shortcut="↵" className={authSubmitClass}>
              Bestätigen
            </Button>
          </AuthForm>
        </AuthLayout>
      </GallerySection>

      <GallerySection title="Einladung · Zeile mit Auswahl und Link">
        <AuthLayout
          className={frame}
          brand={brand}
          meta={meta}
          title="Einladung annehmen"
          lead="Jana Petersen lädt dich in Nordlicht Webstudio ein."
        >
          <AuthInvite>
            <span className="font-semibold">Nordlicht Webstudio</span>
            <span className="text-muted">
              Rolle: Lesen – du kannst alles ansehen und exportieren, aber nichts ändern.
            </span>
          </AuthInvite>
          <AuthForm onSubmit={noop}>
            <AuthRow>
              <Checkbox label="Angemeldet bleiben" defaultChecked />
              <Button variant="link" asChild>
                <a href="#passwort-vergessen">Passwort vergessen?</a>
              </Button>
            </AuthRow>
            <Button type="submit" variant="primary" className={authSubmitClass}>
              Einladung annehmen
            </Button>
          </AuthForm>
        </AuthLayout>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'AuthLayout',
  summary:
    'Karte ohne Navigation: Anmelden, Fehler/gesperrt, Code mit lead und alt, Einladungsbox, Zeile',
  Gallery,
});
