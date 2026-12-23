import { Compass } from "lucide-react";
import { Link } from "react-router-dom";
import { Empty } from "../components/ui";

export default function NotFound() {
  return (
    <Empty icon={Compass} title="Page not found">
      <Link className="text-accent underline" to="/dashboard">
        Back to the dashboard
      </Link>
    </Empty>
  );
}
