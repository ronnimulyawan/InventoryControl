import OutboundTabs from './_components/OutboundTabs';

export default function OutboundLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <OutboundTabs />
      {children}
    </>
  );
}
