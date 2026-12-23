"use client";

import { useState } from "react";

type Props = {
  id: string;
  name: string;
  defaultValue?: string;
};

export default function DateField({ id, name, defaultValue = "" }: Props) {
  const [value, setValue] = useState(defaultValue);

  return (
    <span className={`date-field${value ? "" : " is-empty"}`}>
      <input id={id} name={name} type="date" value={value} onChange={(event) => setValue(event.target.value)} />
      {value ? null : (
        <span className="date-field-hint" aria-hidden="true">
          Select date
        </span>
      )}
    </span>
  );
}
