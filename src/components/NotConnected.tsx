export function NotConnected({ error }: { error: string }) {
  return (
    <div className="alert alert-no">
      {error === 'not_connected'
        ? 'Stays can’t be shown right now: the site is not connected to its database yet.'
        : 'We could not load stays just now. Please refresh in a minute.'}
    </div>
  );
}
