const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const load = require('./load-ts.cjs')({
  'next/navigation': {
    useRouter: () => ({ push() {}, refresh() {} }),
    usePathname: () => '/',
  },
  'next/link': ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
});

const { AuthProvider } = load('src/components/auth/AuthProvider.tsx');
const { Header } = load('src/components/layout/Header.tsx');
const { Sidebar } = load('src/components/layout/Sidebar.tsx');

test('초기 SSR 렌더링 시 로그인 사용자에게는 로그인/회원가입 대신 아이디와 로그아웃이 즉시 표시된다', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      { initialUser: { id: 1, username: 'kim', role: 'USER' } },
      React.createElement(Header)
    )
  );

  assert.match(html, /kim님/);
  assert.match(html, /로그아웃/);
  assert.doesNotMatch(html, />로그인</);
  assert.doesNotMatch(html, />회원가입</);
});

test('초기 SSR 렌더링 시 비로그인 사용자에게는 로그인과 회원가입 버튼이 표시된다', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      { initialUser: null },
      React.createElement(Header)
    )
  );

  assert.match(html, />로그인</);
  assert.match(html, />회원가입</);
  assert.doesNotMatch(html, /로그아웃/);
});

test('초기 SSR 렌더링 시 ADMIN 사용자에게만 사이드바 관리자 메뉴가 즉시 표시된다', () => {
  const adminHtml = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      { initialUser: { id: 2, username: 'admin', role: 'ADMIN' } },
      React.createElement(Sidebar)
    )
  );
  assert.match(adminHtml, /관리자/);
  assert.match(adminHtml, /사용자 관리/);
  assert.match(adminHtml, /문의 확인/);

  const userHtml = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      { initialUser: { id: 3, username: 'user1', role: 'USER' } },
      React.createElement(Sidebar)
    )
  );
  assert.doesNotMatch(userHtml, /사용자 관리/);
  assert.doesNotMatch(userHtml, /문의 확인/);
});
