import { Link } from "react-router";
import { Compass, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";

export default function NotFoundPage({ forbidden = false }: { forbidden?: boolean }) {
  return (
    <EmptyState
      className="mt-10"
      icon={forbidden ? Lock : Compass}
      title={forbidden ? "Kein Zugriff" : "Seite nicht gefunden"}
      description={forbidden ? "Für diesen Bereich fehlen dir die Berechtigungen." : "Die aufgerufene Seite existiert nicht oder wurde verschoben."}
      action={<Button asChild variant="secondary"><Link to="/">Zum Dashboard</Link></Button>}
    />
  );
}
