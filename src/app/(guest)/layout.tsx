import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

// Guest pages: server-rendered, no client JS unless a page needs it (only checkout does). Budget: first screen < 3 s on slow 3G.
export default async function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="wrap">{children}</main>
      <SiteFooter />
    </>
  );
}
