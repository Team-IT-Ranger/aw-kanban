// GET /api/login — พาไปหน้า "Choose an account" ของ Google (OAuth code flow)
// redirect_uri = <origin>/api/login/callback (ต้อง register ใน Google Cloud Console)

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const redirectUri = url.origin + '/api/login/callback';

  const auth = 'https://accounts.google.com/o/oauth2/v2/auth'
    + '?client_id=' + encodeURIComponent(env.OAUTH_CLIENT_ID)
    + '&redirect_uri=' + encodeURIComponent(redirectUri)
    + '&response_type=code'
    + '&scope=' + encodeURIComponent('openid email profile')
    + '&prompt=select_account'
    + '&access_type=online';

  return Response.redirect(auth, 302);
}
