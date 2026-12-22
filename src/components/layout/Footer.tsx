'use client';

import React from 'react';
import Link from 'next/link';

export function Footer() {
    return (
        <footer className="border-t border-[#dce2e8] bg-[#f8fafc]">
            <div className="flex flex-col gap-3 px-6 py-4 text-xs text-[#4b6086] md:flex-row md:items-center md:justify-between md:px-7">
                <p>&copy; {new Date().getFullYear()} Court-Easy. All rights reserved.</p>
                <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
                    <a
                        href="mailto:ocean3885@scourt.go.kr"
                        className="transition-colors hover:text-[#137975]"
                    >
                        ocean3885@scourt.go.kr
                    </a>
                    <Link href="/inquiry" className="transition-colors hover:text-[#137975]">고객지원</Link>
                </div>
            </div>
        </footer>
    );
}
