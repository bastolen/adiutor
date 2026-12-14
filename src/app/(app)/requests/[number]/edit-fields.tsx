/**
 * @file The "Edit fields" dialog on a request's page (decision 0078): one
 * input for every custom field its reader may change, in order. Which those
 * are the service decides (`editable`, from `mayEditField`); the page passes
 * only those. Its text comes from the `requests` namespace, which the page
 * passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';

import { fieldWasName } from '../../_requests/field-form';
import FieldInput, { type FieldInputField } from '../../_requests/field-inputs';
import { changeFieldsAction } from './actions';

/** A field the reader may change, with the request's value for it. */
export interface EditableField extends FieldInputField {
  /** The value in its written form, or `null` when it isn't filled in. */
  written: string | null;
  /** For a choice, the keys of the options chosen. */
  chosen: readonly string[];
}

/**
 * The dialog's inputs, one per field, with the value each started from
 * (`was.<key>`), so only what the editor changed is saved and a field a
 * colleague changed meanwhile is refused rather than overwritten. They're
 * the values the dialog opened with, kept while it's open, also when the
 * page behind it is refreshed: the inputs don't follow a refresh either.
 *
 * @param props - Component props.
 * @param props.fields - The fields the reader may change.
 */
function FieldsInputs({ fields }: { fields: readonly EditableField[] }) {
  const [started] = useState(fields);
  return (
    <>
      {started.map((field) => (
        <div key={field.key}>
          <input type="hidden" name={fieldWasName(field.key)} value={field.written ?? ''} />
          <FieldInput field={field} written={field.written} chosen={field.chosen} />
        </div>
      ))}
    </>
  );
}

/**
 * A button that opens a dialog to change a request's custom fields. Each
 * change shows in the request's history (the staff's own fields for the
 * staff only). When a colleague changed one of them meanwhile, the dialog
 * says so and stays open; the page behind it then shows the request as it
 * is, which the dialog starts from when it's opened again.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.fields - The fields the reader may change, in order.
 * @param props.audience - Who the dialog speaks to: `staff` on a company's request (the company
 *   doesn't see the staff's own fields), `internal` on an internal request, `company` for someone
 *   at the company.
 */
export default function EditFields({
  request,
  fields,
  audience,
}: {
  request: number;
  fields: readonly EditableField[];
  audience: 'staff' | 'internal' | 'company';
}) {
  const t = useTranslations('requests.controls');
  return (
    <ActionDialog
      action={changeFieldsAction}
      fields={{ request: String(request) }}
      triggerLabel={t('editFields')}
      triggerVariant="quiet"
      title={t('fieldsTitle')}
      description={t('fieldsDescription', { audience })}
      confirmLabel={t('saveFields')}
      tone="primary"
      allowedWhileSignedInAs
    >
      <FieldsInputs fields={fields} />
    </ActionDialog>
  );
}
