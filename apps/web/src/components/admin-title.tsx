import type { ReactNode } from "react";

/** Console page heading: compact serif title with actions on the right. */
const AdminTitle = ({
  title,
  actions,
}: {
  title: ReactNode;
  actions?: ReactNode;
}) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <h1 className="font-display text-2xl font-semibold">{title}</h1>
    {actions ? (
      <div className="flex flex-wrap items-end gap-2">{actions}</div>
    ) : null}
  </div>
);

export default AdminTitle;
