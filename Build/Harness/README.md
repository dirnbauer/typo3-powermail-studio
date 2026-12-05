# Design harness

Views of Powermail Studio outside the backend: the backend's real stylesheet and
its own Lit, the contract fixture instead of the API. For designing and for
browser tests of the interface before the server side exists.

In the lab, link the package into the web root once (inside the container):

    ddev exec ln -sfn /var/www/html/packages/webcon_forms /var/www/html/public/_assets/powermail-studio-dev

and open `https://webconsulting-typo3-lab.ddev.site/_assets/powermail-studio-dev/Build/Harness/logic.html`.

The two `_assets/<hash>` paths in the pages are TYPO3's published `cms-backend`
and `cms-core` folders; the hash is the md5 of the package path and the same
on every installation that keeps them in `vendor/typo3/`.
