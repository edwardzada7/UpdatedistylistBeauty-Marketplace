import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import Mascot from "@/components/Mascot";

const EmptyState = ({
  icon: Icon = AlertCircle,
  title = "No data found",
  description = "",
  actionLabel = "",
  onAction = null,
  mascot = "waiting",
}) => {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      {mascot ? (
        <Mascot expression={mascot} size={112} className="mb-3" />
      ) : (
        <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
          <Icon className="h-8 w-8 text-gray-400" />
        </div>
      )}
      <h3 className="text-lg font-semibold text-gray-900 mb-2">{title}</h3>
      {description && (
        <p className="text-sm text-gray-600 mb-4 max-w-sm">{description}</p>
      )}
      {actionLabel && onAction && (
        <Button onClick={onAction} variant="outline">
          {actionLabel}
        </Button>
      )}
    </div>
  );
};

export default EmptyState;
