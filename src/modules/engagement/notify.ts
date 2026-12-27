import { prisma } from '../../config/prisma';

export async function createNotification(input: {
  userId: string;
  title: string;
  message: string;
  link?: string;
}): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        userId: input.userId,
        title: input.title,
        message: input.message,
        link: input.link,
      },
    });
  } catch (err) {
    console.error('Notification error:', err);
  }
}