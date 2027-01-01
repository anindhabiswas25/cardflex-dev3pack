import { playerImage } from "@/lib/shareImage";

export const GET = async (_: Request, { params }: { params: Promise<{ wallet: string }> }) => playerImage((await params).wallet, "share");
