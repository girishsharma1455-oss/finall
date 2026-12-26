export type ChannelType = 'public' | 'private' | 'dm' | 'group' | 'project_linked';

export type ChatChannel = {
  id: string;
  type: ChannelType;
  name: string;
  topic: string;
  linkedProjectId: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

export type LinkedChatTask =
  | { id: string; redacted: true }
  | {
      id: string;
      redacted?: false;
      code: string;
      title: string;
      status: string;
      priority: string;
      dueDate: string | null;
      assigneeName: string | null;
      projectId: string;
    };

export type ChatMessageItem = {
  id: string;
  channelId: string;
  threadRootId: string | null;
  senderId: string;
  senderName: string;
  clientNonce: string | null;
  content: string;
  priority: 'normal' | 'urgent';
  reactions: Record<string, string[]>;
  linkedEntityType: string | null;
  linkedEntityId: string | null;
  linkedTask: LinkedChatTask | null;
  replyCount: number;
  readByCount?: number;
  totalMembers?: number;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  optimistic?: boolean;
};

export type ChatProjectRef = { id: string; keyPrefix: string; name: string };
export type ChatMemberRef = { id: string; name: string; email: string; role: string };
export type ChatContact = {
  id: string;
  email: string;
  name: string;
  note: string;
  isMember: boolean;
  createdAt: string;
};

export const QUICK_EMOJIS = ['👍', '👀', '🎉', '🔥', '✅'];
