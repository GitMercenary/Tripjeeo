'use client';

/**
 * "Dates not decided? Search anyway": sends the search form without its dates (destination and guests are kept).
 * Works without JavaScript too: formNoValidate skips the "pick a date" check, and empty dates mean "no dates".
 */
export function SearchAnyway({ form }: { form: string }) {
  const onClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const f = e.currentTarget.form;
    // Disabled fields are not sent; turn them back on in case the guest comes back with the browser's Back button.
    const dates = f ? [...f.querySelectorAll<HTMLInputElement>('input[type=date]')] : [];
    dates.forEach((d) => { d.disabled = true; });
    setTimeout(() => dates.forEach((d) => { d.disabled = false; }), 0);
  };
  return (
    <button type="submit" form={form} formNoValidate formAction="/#stays" className="linkish" onClick={onClick}>
      Dates not decided? Search anyway
    </button>
  );
}
