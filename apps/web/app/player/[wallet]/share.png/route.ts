import { playerImage } from "@/lib/shareImage";

export const GET = async (req: Request, { params }: { params: Promise<{ wallet: string }> }) => playerImage((await params).wallet, req);
