import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { respondToLinkRequest } from "@/services/linkRequests";

interface NotificationItemProps {
  notification: {
    id: string;
    type: string;
    title: string;
    message: string;
    read: boolean;
    metadata: any;
    created_at: string;
  };
  onMarkAsRead: (id: string) => void;
  onAction: () => void;
}

export function NotificationItem({ notification, onMarkAsRead, onAction }: NotificationItemProps) {
  const navigate = useNavigate();

  // One call answers a link request, in the database: the request, the student's parent
  // and the parent's notification change together, or nothing does.
  const handleAnswerLinkRequest = async (accept: boolean) => {
    const requestId = notification.metadata?.request_id;
    if (!requestId) return;

    try {
      await respondToLinkRequest(requestId, accept);
      await onMarkAsRead(notification.id);
      toast.success(accept ? "Link request accepted!" : "Link request rejected");
      onAction();
    } catch (error) {
      console.error("Error answering link request:", error);
      toast.error(accept ? "Failed to accept link request" : "Failed to reject link request");
    }
  };

  const handleClick = () => {
    if (!notification.read) {
      onMarkAsRead(notification.id);
    }
    if (notification.type === "parent_assignment") {
      navigate("/dashboard/student/assignments");
      onAction();
    } else if (notification.type === "assignment_completed") {
      navigate("/dashboard/parent");
      onAction();
    } else if (
      notification.type === "duel_challenge" ||
      notification.type === "duel_accepted" ||
      notification.type === "duel_declined" ||
      notification.type === "duel_result"
    ) {
      navigate("/dashboard/student/duel-of-minds");
      onAction();
    }
  };

  return (
    <div
      className={`p-4 hover:bg-muted/50 transition-colors cursor-pointer ${
        !notification.read ? "bg-primary-light/20" : ""
      }`}
      onClick={handleClick}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <h4 className="font-semibold text-sm">{notification.title}</h4>
          <p className="text-sm text-muted-foreground mt-1">{notification.message}</p>
          <p className="text-xs text-muted-foreground mt-2">
            {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
          </p>
        </div>
        {!notification.read && (
          <div className="h-2 w-2 rounded-full bg-primary flex-shrink-0 mt-1" />
        )}
      </div>

      {notification.type === "link_request" && notification.metadata?.request_id && (
        <div className="flex gap-2 mt-3">
          <Button
            size="sm"
            variant="default"
            onClick={(e) => {
              e.stopPropagation();
              handleAnswerLinkRequest(true);
            }}
            className="flex-1"
          >
            <Check className="h-4 w-4 mr-1" />
            Accept
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              handleAnswerLinkRequest(false);
            }}
            className="flex-1"
          >
            <X className="h-4 w-4 mr-1" />
            Reject
          </Button>
        </div>
      )}
    </div>
  );
}
