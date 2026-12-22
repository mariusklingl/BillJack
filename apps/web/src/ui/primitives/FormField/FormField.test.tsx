import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Input } from '../Input/index.ts';
import { FormField } from './FormField.tsx';
import { FormFieldGroup } from './FormFieldGroup.tsx';
import { FormSection, FormSectionStatus } from './FormSection.tsx';

describe('FormField', () => {
  it('names the control by its label and marks required fields', () => {
    render(
      <FormField label="Rechnungsdatum" required>
        <Input />
      </FormField>,
    );
    const input = screen.getByRole('textbox', { name: /Rechnungsdatum/ });
    expect(input).toBeRequired();
    expect(screen.getByText('*')).toHaveAttribute('aria-hidden', 'true');
  });

  it('connects the hint through aria-describedby', () => {
    render(
      <FormField label="Zahlungsziel" hint="fällig am 28.06.2027">
        <Input />
      </FormField>,
    );
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('fällig am 28.06.2027');
  });

  it('an error replaces the hint and invalidates the control', () => {
    render(
      <FormField label="Bis" hint="Hinweis" error="Wähle ein Datum ab 01.06.2027.">
        <Input />
      </FormField>,
    );
    const input = screen.getByRole('textbox');
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('Wähle ein Datum ab 01.06.2027.');
    expect(screen.queryByText('Hinweis')).toBeNull();
  });

  it('a warning says "Prüfen:", is not invalid and is outranked by an error', () => {
    const { rerender } = render(
      <FormField label="Nr." warning="Gleiche Nummer wie Beleg vom 08.06.2027.">
        <Input />
      </FormField>,
    );
    const input = screen.getByRole('textbox');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAccessibleDescription(/Prüfen: Gleiche Nummer/);
    rerender(
      <FormField label="Nr." warning="W" error="E">
        <Input />
      </FormField>,
    );
    expect(screen.getByRole('textbox')).toBeInvalid();
    expect(screen.queryByText('W')).toBeNull();
  });

  it('passes disabled to the control and dims the label', () => {
    render(
      <FormField label="Nummer" disabled hint="Nächste Nummer: RE-2048">
        <Input />
      </FormField>,
    );
    expect(screen.getByRole('textbox')).toBeDisabled();
    expect(screen.getByText('Nummer')).toHaveClass('text-disabled');
  });

  it('uses the small field size for inline-sm', () => {
    render(
      <FormField label="Nr." layout="inline-sm">
        <Input />
      </FormField>,
    );
    expect(screen.getByRole('textbox').parentElement).toHaveClass('h-control-sm');
  });

  it('passes ref, className and native attributes to the wrapper', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <FormField ref={ref} label="X" className="col-span-full" data-x="1">
        <Input />
      </FormField>,
    );
    expect(ref.current).toHaveClass('col-span-full');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });

  it('Secret: never shows a value; "Ändern …" opens an empty password field, Abbrechen closes it', async () => {
    const user = userEvent.setup();
    render(
      <FormField label="Postfach-Passwort">
        <FormField.Secret objectName="Passwort" setAt="02.03.2027" setBy="Jana Petersen" />
      </FormField>,
    );
    expect(screen.getByText(/Hinterlegt am 02.03.2027/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Passwort Ändern …' }));
    const field = document.querySelector('input[type="password"]');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('autocomplete', 'new-password');
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(document.querySelector('input')).toBeNull();
  });

  it('Secret without a value offers "Hinterlegen …"', () => {
    render(
      <FormField label="Zugang">
        <FormField.Secret objectName="Passwort" />
      </FormField>,
    );
    expect(screen.getByText('Noch nicht hinterlegt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passwort Hinterlegen …' })).toBeInTheDocument();
  });

  it('Fixed: shows the text as a group, not as a field', () => {
    render(
      <FormField label="Hinweis">
        <FormField.Fixed>Steuerfreie Leistung nach § 19 Abs. 1 UStG.</FormField.Fixed>
      </FormField>,
    );
    expect(screen.getByRole('group')).toHaveTextContent('§ 19');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('FormFieldGroup', () => {
  it('is a fieldset with a legend; an error describes the group', () => {
    render(
      <FormFieldGroup label="PLZ und Ort" required error="Gib eine fünfstellige Postleitzahl ein.">
        <Input aria-label="PLZ" />
        <Input aria-label="Ort" />
      </FormFieldGroup>,
    );
    const group = screen.getByRole('group', { name: /PLZ und Ort/ });
    expect(group).toHaveAccessibleDescription('Gib eine fünfstellige Postleitzahl ein.');
    expect(screen.getByRole('textbox', { name: 'PLZ' })).toBeInTheDocument();
  });

  it('passes ref-less native attributes and className', () => {
    render(
      <FormFieldGroup label="G" className="col-span-full" data-x="1">
        <Input aria-label="A" />
      </FormFieldGroup>,
    );
    expect(screen.getByRole('group', { name: 'G' })).toHaveClass('col-span-full');
  });
});

describe('FormSection', () => {
  it('is a labelled region with the fields in it and a footer in settings', () => {
    render(
      <FormSection
        title="Unternehmen"
        variant="settings"
        description="Steht im Briefkopf."
        footer={<FormSectionStatus state="dirty" />}
      >
        <FormField label="Inhaberin">
          <Input />
        </FormField>
      </FormSection>,
    );
    expect(screen.getByRole('region', { name: 'Unternehmen' })).toBeInTheDocument();
    expect(screen.getByText('Nicht gespeicherte Änderungen')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Inhaberin' })).toBeInTheDocument();
  });

  it('omits the footer in the editor variant and passes className', () => {
    render(
      <FormSection title="Texte" footer="F" className="mt-4">
        <span>x</span>
      </FormSection>,
    );
    expect(screen.queryByText('F')).toBeNull();
    expect(screen.getByRole('region', { name: 'Texte' })).toHaveClass('mt-4');
  });
});
