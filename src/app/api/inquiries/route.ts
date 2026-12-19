import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getUserFromRequest } from '@/lib/auth';
import { ensureInquiryReplyEmailColumn, isValidReplyEmail } from '@/lib/inquiries';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const title = typeof body?.title === 'string' ? body.title.trim() : '';
        const content = typeof body?.content === 'string' ? body.content.trim() : '';
        const replyEmail = typeof body?.replyEmail === 'string' ? body.replyEmail.trim() : '';

        if (!title) {
            return NextResponse.json({ error: '제목을 입력해주세요.' }, { status: 400 });
        }
        if (title.length > 200) {
            return NextResponse.json({ error: '제목은 200자 이하로 입력해주세요.' }, { status: 400 });
        }
        if (!content) {
            return NextResponse.json({ error: '문의 내용을 입력해주세요.' }, { status: 400 });
        }
        if (content.length > 10000) {
            return NextResponse.json({ error: '문의 내용은 10,000자 이하로 입력해주세요.' }, { status: 400 });
        }
        if (replyEmail && !isValidReplyEmail(replyEmail)) {
            return NextResponse.json({ error: '올바른 이메일 주소를 입력해주세요.' }, { status: 400 });
        }

        // 사용자 정보 확인 (로그인한 경우)
        const token = request.cookies.get('auth_token')?.value;
        let userId = null;

        if (token) {
            try {
                userId = (await getUserFromRequest(request))?.id ?? null;
            } catch {
                // 토큰이 유효하지 않은 경우 무시하고 비회원으로 처리
            }
        }

        await ensureInquiryReplyEmailColumn();
        await query(
            'INSERT INTO inquiries (user_id, title, content, reply_email) VALUES ($1, $2, $3, $4)',
            [userId, title, content, replyEmail || null],
        );

        return NextResponse.json({ message: '문의가 성공적으로 접수되었습니다.' }, { status: 201 });
    } catch (error) {
        console.error('Inquiry submission error:', error);
        return NextResponse.json({ error: '서버 오류가 발생했습니다.' }, { status: 500 });
    }
}
