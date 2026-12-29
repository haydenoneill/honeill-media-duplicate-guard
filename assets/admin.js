/* Forms with data-confirm ask first: the same in every HONeill plugin that has no dialog of its own. "asked" tells the server that it needn't. */
document.addEventListener( 'submit', function ( e ) {
	var question = e.target.getAttribute && e.target.getAttribute( 'data-confirm' );
	if ( question && ! window.confirm( question ) ) {
		e.preventDefault();
	} else if ( question ) {
		e.target.insertAdjacentHTML( 'beforeend', '<input type="hidden" name="asked" value="1">' );
	}
} );
/** Moves the library check along while its progress is on screen, and keeps the bar up to date. */
( function ( wp ) {
	'use strict';

	const box = document.querySelector( '[data-honeill-mdg-progress]' );
	if ( ! box ) {
		return;
	}
	const { __, sprintf } = wp.i18n;
	const bar = box.querySelector( 'progress' );
	const count = box.querySelector( '[data-honeill-mdg-count]' );
	const said = box.querySelector( '[data-honeill-mdg-said]' );
	const locale = document.documentElement.lang || undefined;
	let failures = 0;

	async function step() {
		try {
			const now = await wp.apiFetch( { path: '/honeill-media-duplicate-guard/v1/catch-up', method: 'POST' } );
			failures = 0;
			if ( now.failed ) {
				said.textContent = __( 'It can\'t start: the database didn\'t let the plugin make its table. Ask your host whether the site\'s database user may create tables.', 'honeill-media-duplicate-guard' );
				return;
			}
			bar.max = Math.max( 1, now.total );
			bar.value = now.total - now.left;
			/* translators: 1: images done, 2: images in the library. */
			count.textContent = sprintf( __( '%1$s of %2$s images', 'honeill-media-duplicate-guard' ), ( now.total - now.left ).toLocaleString( locale ), now.total.toLocaleString( locale ) );
			if ( now.left < 1 ) {
				bar.value = bar.max;
				said.textContent = __( 'Finished. Every new upload is now checked against your media library.', 'honeill-media-duplicate-guard' );
				return;
			}
			setTimeout( step, now.worked ? 0 : 3000 );
		} catch ( error ) {
			failures++;
			if ( failures < 4 ) {
				setTimeout( step, failures * 3000 );
			} else {
				said.textContent = __( 'The site stopped answering, so this page has stopped. It carries on in the background; reload the page to try again.', 'honeill-media-duplicate-guard' );
			}
		}
	}
	step();
} )( window.wp );
