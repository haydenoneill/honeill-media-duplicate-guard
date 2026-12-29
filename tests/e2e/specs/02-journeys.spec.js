// What people adding images meet, with real uploads: a new image goes straight in, one the library already has brings
// up the question, a check that goes wrong costs nobody their upload, and every file arrives once. Then the settings
// and the log. This file is this plugin's own; the other specs are shared. It runs before them, so the screens they
// check have something on them.
const crypto = require( 'node:crypto' );
const fs = require( 'node:fs' );
const path = require( 'node:path' );
const zlib = require( 'node:zlib' );
const AxeBuilder = require( '@axe-core/playwright' ).default;
const { test, expect: briefly, plugin, dir, url, wp, signIn } = require( '../support/site' );

// Making the sizes of an image in the browser takes a busy machine longer than the half minute the other specs allow.
const expect = briefly.configure( { timeout: 90000 } );

// WordPress 7.2 has two ways to upload. On a secure address, in a recent Chromium, the browser makes the smaller
// sizes and everything goes through the REST API; elsewhere the file is posted as it always was and the server makes
// them. localhost counts as secure and 127.0.0.1 doesn't, so the site answers at both.
const routes = {
	'sizes made in the browser': url.replace( '127.0.0.1', 'localhost' ),
	'sizes made on the server': url,
};

const screens = {
	'Media Library': {
		address: '/wp-admin/upload.php?mode=grid',
		ready: ( page ) => page.click( '.page-title-action' ),
		button: '.uploader-inline .browser',
		arrived: ( page, name ) => page.locator( `.attachments .attachment[aria-label="${ name }"]:not(.uploading)` ),
	},
	'Add New Media File': {
		address: '/wp-admin/media-new.php',
		ready: () => {},
		button: '#plupload-browse-button',
		arrived: ( page, name ) => page.locator( '#media-items .media-item', { has: page.locator( '.edit-attachment' ) } ).filter( { hasText: new RegExp( `(^|\\s)${ name }(\\s|$)` ) } ),
	},
};

/** A PNG of coloured squares: the same seed gives the same picture, at any size. */
function picture( seed, width = 320, height = 240 ) {
	const squares = crypto.createHash( 'shake256', { outputLength: 9 * 8 * 3 } ).update( seed ).digest();
	const pixels = Buffer.alloc( ( width * 3 + 1 ) * height );
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) {
			const square = ( Math.floor( y * 8 / height ) * 9 + Math.floor( x * 9 / width ) ) * 3;
			squares.copy( pixels, y * ( width * 3 + 1 ) + 1 + x * 3, square, square + 3 );
		}
	}
	const chunk = function ( type, data ) {
		const body = Buffer.concat( [ Buffer.from( type ), data ] );
		const numbers = Buffer.alloc( 8 );
		numbers.writeUInt32BE( data.length, 0 );
		numbers.writeUInt32BE( zlib.crc32( body ), 4 );
		return Buffer.concat( [ numbers.subarray( 0, 4 ), body, numbers.subarray( 4 ) ] );
	};
	const header = Buffer.from( [ 0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0 ] );
	header.writeUInt32BE( width, 0 );
	header.writeUInt32BE( height, 4 );
	return Buffer.concat( [ Buffer.from( '89504e470d0a1a0a', 'hex' ), chunk( 'IHDR', header ), chunk( 'IDAT', zlib.deflateSync( pixels ) ), chunk( 'IEND', Buffer.alloc( 0 ) ) ] );
}
const image = ( name, seed = name, ...size ) => ( { name: name + '.png', mimeType: 'image/png', buffer: picture( seed, ...size ) } );
const textFile = ( name ) => ( { name: name + '.txt', mimeType: 'text/plain', buffer: Buffer.from( name ) } );

let last = Date.now();
/** A name, and so a picture, that nothing in the library has, also when the tests run again on the same site. */
const fresh = ( word ) => `${ word }-${ last++ }`;

/** The titles in the media library that start like this, in order. */
const library = ( start ) => wp( 'post', 'list', '--post_type=attachment', '--post_status=any', '--field=post_title' ).split( '\n' ).filter( ( title ) => title.startsWith( start ) ).sort();

const uploadsTo = /\/async-upload\.php$|\/wp\/v2\/media([?&]|$)/;

/** Counts the files a page uploads from now on, by either route. */
function countUploads( page ) {
	const uploads = { sent: 0 };
	page.on( 'request', ( request ) => {
		const form = /^multipart\/form-data/.test( request.headers()[ 'content-type' ] || '' );
		if ( form && uploadsTo.test( decodeURIComponent( request.url() ) ) ) {
			uploads.sent++;
		}
	} );
	return uploads;
}

const checks = /honeill-media-duplicate-guard(%2F|\/)v1(%2F|\/)check/;
const question = ( page ) => page.locator( 'dialog.honeill-mdg-dialog' );
const answer = ( page, words ) => question( page ).getByRole( 'button', { name: words } ).click();

async function open( page, screen ) {
	await page.goto( screen.address );
	await screen.ready( page );
}

/** Picks files with the screen's own button. */
async function pick( page, screen, ...files ) {
	const [ chooser ] = await Promise.all( [ page.waitForEvent( 'filechooser' ), page.click( screen.button ) ] );
	await chooser.setFiles( files );
}

const canvas = ( page ) => page.frameLocator( 'iframe[name="editor-canvas"]' );
/** The attachment IDs in the post's image blocks, in order; null for one that is empty or still uploading. */
const imageBlocks = ( page ) => page.evaluate( () => {
	const { getBlock, getClientIdsWithDescendants } = window.wp.data.select( 'core/block-editor' );
	return getClientIdsWithDescendants().map( getBlock ).filter( ( block ) => block.name === 'core/image' ).map( ( block ) => block.attributes.id || null );
} );

async function openEditor( page ) {
	await page.goto( '/wp-admin/post-new.php' );
	await page.waitForFunction( () => window.wp?.data?.select( 'core/block-editor' )?.getSettings().mediaUpload?.honeillMdg );
	await page.evaluate( () => window.wp.data.dispatch( 'core/preferences' ).set( 'core/edit-post', 'welcomeGuide', false ) );
}

/** Adds an empty block at the end of the post and returns it. */
async function addBlock( page, name ) {
	await page.evaluate( ( type ) => window.wp.data.dispatch( 'core/block-editor' ).insertBlock( window.wp.blocks.createBlock( type ) ), name );
	return canvas( page ).locator( '.wp-block.is-selected' );
}

/** Picks files with the block's own "Upload" button. */
const uploadIn = async ( block, ...files ) => ( await block ).locator( 'input[type="file"]' ).setInputFiles( files );

test.beforeAll( () => {
	for ( const name of [ 'WP_HOME', 'WP_SITEURL' ] ) {
		wp( 'config', 'set', name, `'http://' . ( $_SERVER['HTTP_HOST'] ?? '${ new URL( url ).host }' )`, '--raw' );
	}
} );

test.beforeEach( async ( { page } ) => {
	await signIn( page, 'administrator' );
} );

test( 'with no images yet, the screen says so', async ( { page } ) => {
	test.skip( library( '' ).some( Boolean ), 'The tests have run on this site before.' );
	await page.goto( '/wp-admin/plugins.php' );
	await expect( page.getByText( 'is getting to know your media library' ) ).toHaveCount( 0 );
	await page.goto( settings );
	await expect( page.getByText( 'Your media library has no images yet.' ) ).toBeVisible();
} );

for ( const [ route, address ] of Object.entries( routes ) ) {
	for ( const [ name, screen ] of Object.entries( screens ) ) {
		test.describe( `${ name }, ${ route }`, () => {
			test.use( { baseURL: address } );
			test.beforeEach( ( { page } ) => open( page, screen ) );

			test( 'a new image goes in, and nobody is asked anything', async ( { page } ) => {
				const inBrowser = address !== url && parseFloat( wp( 'core', 'version' ) ) >= 7.2;
				expect( await page.evaluate( () => Boolean( window.__wpMediaFrameUpload || window.__wpMediaNewUpload ) ), 'whether the browser makes the sizes' ).toBe( inBrowser );
				const uploads = countUploads( page );
				const title = fresh( 'new' );
				await pick( page, screen, image( title ) );
				await expect( screen.arrived( page, title ) ).toHaveCount( 1 );
				await expect( question( page ) ).toHaveCount( 0 );
				expect( library( title ) ).toEqual( [ title ] );
				expect( uploads.sent ).toBe( 1 );
			} );

			test( 'an image the library has brings up the question, and each answer does what it says', async ( { page } ) => {
				const title = fresh( 'had' );
				await pick( page, screen, image( title ) );
				await expect( screen.arrived( page, title ) ).toHaveCount( 1 );
				const uploads = countUploads( page );

				await pick( page, screen, image( title + '-skipped', title ) );
				await expect( question( page ) ).toContainText( 'This image is already in your media library' );
				await expect( question( page ) ).toContainText( title + '.png' );
				await answer( page, 'Don\'t upload it' );
				await expect( page.getByText( '1 image was not uploaded.' ) ).toBeVisible();
				expect( library( title ) ).toEqual( [ title ] );
				expect( uploads.sent ).toBe( 0 );

				await pick( page, screen, image( title + '-copy', title ) );
				await answer( page, 'Upload a copy anyway' );
				await expect( screen.arrived( page, title + '-copy' ) ).toHaveCount( 1 );
				expect( library( title ) ).toEqual( [ title, title + '-copy' ] );
				expect( uploads.sent ).toBe( 1 );

				await pick( page, screen, image( title + '-used', title ) );
				await answer( page, 'Use the existing image' );
				if ( name === 'Media Library' ) {
					await expect( page.locator( '.attachment-details [data-setting="title"] input' ) ).toHaveValue( title );
				} else {
					await expect( screen.arrived( page, title ) ).toHaveCount( 2 );
				}
				expect( library( title ) ).toEqual( [ title, title + '-copy' ] );
				expect( uploads.sent ).toBe( 1 );
			} );

			test( 'several files at once each arrive once', async ( { page } ) => {
				const start = fresh( 'several' );
				const titles = [ 'a', 'b', 'c', 'd' ].map( ( letter ) => `${ start }-${ letter }` );
				const uploads = countUploads( page );
				await pick( page, screen, image( titles[ 0 ] ), image( titles[ 1 ] ), textFile( titles[ 2 ] ), image( titles[ 3 ] ) );
				for ( const title of titles ) {
					await expect( screen.arrived( page, title ) ).toHaveCount( 1 );
				}
				expect( library( start ) ).toEqual( titles );
				expect( uploads.sent ).toBe( 4 );
			} );

			test( 'a check the site answers with an error lets the upload through', async ( { page } ) => {
				const title = fresh( 'error' );
				await pick( page, screen, image( title ) );
				await expect( screen.arrived( page, title ) ).toHaveCount( 1 );
				let checked = 0;
				await page.route( checks, ( request ) => {
					checked++;
					return request.fulfill( { status: 500, json: { code: 'internal_server_error', message: 'There has been a critical error on this website.' } } );
				} );
				const uploads = countUploads( page );
				// The first is in the library: had its check worked, there would be a question.
				await pick( page, screen, image( title + '-again', title ), image( title + '-other' ) );
				await expect( screen.arrived( page, title + '-again' ) ).toHaveCount( 1 );
				await expect( screen.arrived( page, title + '-other' ) ).toHaveCount( 1 );
				await expect( question( page ) ).toHaveCount( 0 );
				expect( library( title ) ).toEqual( [ title, title + '-again', title + '-other' ] );
				expect( [ checked, uploads.sent ] ).toEqual( [ 2, 2 ] );
			} );
		} );
	}

	test.describe( `Block editor, ${ route }`, () => {
		test.use( { baseURL: address } );
		test.beforeEach( ( { page } ) => openEditor( page ) );

		test( 'an image block takes a new image, and asks about one the library has', async ( { page } ) => {
			const uploads = countUploads( page );
			const title = fresh( 'block' );
			await uploadIn( addBlock( page, 'core/image' ), image( title ) );
			await expect.poll( () => imageBlocks( page ) ).toEqual( [ expect.any( Number ) ] );
			const [ id ] = await imageBlocks( page );

			// The same picture at another size: not the same file, but it looks the same.
			await uploadIn( addBlock( page, 'core/image' ), image( title + '-used', title, 640, 480 ) );
			await expect( question( page ) ).toContainText( 'You may already have this image' );
			await answer( page, 'Use the existing image' );
			await expect.poll( () => imageBlocks( page ) ).toEqual( [ id, id ] );
			expect( uploads.sent ).toBe( 1 );

			await uploadIn( addBlock( page, 'core/image' ), image( title + '-copy', title ) );
			await answer( page, 'Upload a copy anyway' );
			await expect.poll( () => imageBlocks( page ) ).toEqual( [ id, id, expect.any( Number ) ] );

			await uploadIn( addBlock( page, 'core/image' ), image( title + '-skipped', title ) );
			await answer( page, 'Don\'t upload it' );
			await expect( page.getByText( title + '-skipped.png was not uploaded.' ).first() ).toBeVisible();
			expect( ( await imageBlocks( page ) )[ 3 ] ).toBe( null );
			expect( library( title ) ).toEqual( [ title, title + '-copy' ] );
			expect( uploads.sent ).toBe( 2 );
		} );

		test( 'a gallery gets each of its files once, among them the image the library had', async ( { page } ) => {
			const title = fresh( 'gallery' );
			await uploadIn( addBlock( page, 'core/image' ), image( title ) );
			await expect.poll( () => imageBlocks( page ) ).toEqual( [ expect.any( Number ) ] );
			const [ id ] = await imageBlocks( page );
			const uploads = countUploads( page );
			await uploadIn( addBlock( page, 'core/gallery' ), image( title + '-a' ), image( title + '-again', title ), image( title + '-b' ) );
			await answer( page, 'Use the existing image' );
			await expect.poll( async () => ( await imageBlocks( page ) ).filter( Number ).length ).toBe( 4 );
			const gallery = ( await imageBlocks( page ) ).slice( 1 );
			expect( gallery ).toContain( id );
			expect( new Set( gallery ).size ).toBe( 3 );
			expect( library( title ) ).toEqual( [ title, title + '-a', title + '-b' ] );
			expect( uploads.sent ).toBe( 2 );
		} );

		// WordPress uploads each image of a gallery by itself. To the person it is one upload.
		test( 'one answer goes for a whole gallery, and a new image picked twice goes in once', async ( { page } ) => {
			const title = fresh( 'folder' );
			const screen = screens[ 'Add New Media File' ];
			await open( page, screen );
			await pick( page, screen, image( title + '-a' ), image( title + '-b' ) );
			await expect( screen.arrived( page, title + '-a' ) ).toHaveCount( 1 );
			await expect( screen.arrived( page, title + '-b' ) ).toHaveCount( 1 );

			await openEditor( page );
			const uploads = countUploads( page );
			// The new image is held back until its twin has been asked about, or it could be in the library already.
			let letGo;
			const held = new Promise( ( resolve ) => {
				letGo = resolve;
			} );
			await page.route( ( address ) => uploadsTo.test( decodeURIComponent( address.href ) ), async ( request ) => {
				await held;
				await request.continue();
			} );
			await uploadIn( addBlock( page, 'core/gallery' ), image( title + '-a2', title + '-a' ), image( title + '-c' ), image( title + '-b2', title + '-b' ), image( title + '-c2', title + '-c' ) );
			await question( page ).getByLabel( 'Do this for every duplicate in this upload' ).check();
			await answer( page, 'Use the existing image' );
			await expect( question( page ) ).toContainText( 'You picked this image twice' );
			await answer( page, 'Don\'t upload it' );
			letGo();
			await expect.poll( async () => ( await imageBlocks( page ) ).filter( Number ).length ).toBe( 3 );
			await expect( question( page ) ).toHaveCount( 0 );
			expect( library( title ) ).toEqual( [ title + '-a', title + '-b', title + '-c' ] );
			expect( uploads.sent ).toBe( 1 );

			await uploadIn( addBlock( page, 'core/image' ), image( title + '-later', title + '-a' ) );
			await expect( question( page ), 'the answer was for that upload only' ).toContainText( 'This image is already in your media library' );
			await answer( page, 'Don\'t upload it' );
		} );

		test( 'the media pop-up selects the image the library had', async ( { page } ) => {
			const title = fresh( 'popup' );
			await uploadIn( addBlock( page, 'core/image' ), image( title ) );
			await expect.poll( () => imageBlocks( page ) ).toEqual( [ expect.any( Number ) ] );
			const [ id ] = await imageBlocks( page );
			const uploads = countUploads( page );
			await ( await addBlock( page, 'core/image' ) ).getByRole( 'button', { name: 'Media Library' } ).click();
			await page.getByRole( 'tab', { name: 'Upload files' } ).click();
			await page.evaluate( () => window.wp.apiFetch.use( ( options, next ) => {
				window.checkedFor = options.body?.get?.( 'post' ) || window.checkedFor;
				return next( options );
			} ) );
			await pick( page, { button: '.media-modal .uploader-inline .browser' }, image( title + '-again', title ) );
			await answer( page, 'Use the existing image' );
			expect( await page.evaluate( () => window.checkedFor === String( window.wp.data.select( 'core/editor' ).getCurrentPostId() ) ), 'the check names the post: its language can count' ).toBe( true );
			await expect( page.locator( `.media-modal .attachment.selected[data-id="${ id }"]` ) ).toHaveCount( 1 );
			await page.locator( '.media-modal .media-button-select' ).click();
			await expect.poll( () => imageBlocks( page ) ).toEqual( [ id, id ] );
			expect( library( title ) ).toEqual( [ title ] );
			expect( uploads.sent ).toBe( 0 );
		} );

		// Since WordPress 7.2 the featured image button is a field of its own, which uploads what is dropped on it by another way than blocks.
		const FEATURED = '.media-edit__picker-button .components-drop-zone, .editor-post-featured-image .components-drop-zone';
		const dropOn = async function ( page, place, { name, mimeType, buffer } ) {
			const dataTransfer = await page.evaluateHandle( ( [ base64, ...file ] ) => {
				const dropped = new DataTransfer();
				dropped.items.add( new File( [ Uint8Array.from( atob( base64 ), ( byte ) => byte.charCodeAt( 0 ) ) ], file[ 0 ], { type: file[ 1 ] } ) );
				return dropped;
			}, [ buffer.toString( 'base64' ), name, mimeType ] );
			await page.locator( place ).dispatchEvent( 'drop', { dataTransfer } );
		};
		const featuredIn = ( page ) => () => page.evaluate( () => window.wp.data.select( 'core/editor' ).getEditedPostAttribute( 'featured_media' ) );
		/** Before 7.2 the button is in a panel that starts closed. */
		const showFeatured = async function ( page ) {
			await page.evaluate( () => window.wp.data.dispatch( 'core/block-editor' ).clearSelectedBlock() );
			const panel = page.locator( '.components-panel__body-toggle[aria-expanded="false"]', { hasText: 'Featured image' } );
			await expect( page.locator( FEATURED ).or( panel ).first() ).toBeAttached();
			if ( await panel.count() ) {
				await panel.click();
			}
		};
		/** Holds every check until the function this returns is called. */
		const holdChecks = async function ( page ) {
			let letGo;
			const held = new Promise( ( resolve ) => {
				letGo = resolve;
			} );
			await page.route( checks, async ( request ) => {
				await held;
				await request.continue();
			} );
			return letGo;
		};

		test( 'an image dropped on the featured image button is asked about, and "Don\'t upload it" leaves the old one there', async ( { page } ) => {
			const title = fresh( 'featured' );
			const uploads = countUploads( page );
			const drop = ( file ) => dropOn( page, FEATURED, file );
			const featured = featuredIn( page );

			await showFeatured( page );
			await drop( image( title ) );
			await expect.poll( featured ).toBeGreaterThan( 0 );
			const first = await featured();
			await drop( image( title + '-other' ) );
			await expect.poll( featured ).not.toBe( first );
			const second = await featured();
			expect( second ).toBeGreaterThan( 0 );

			await drop( image( title + '-skipped', title ) );
			await expect( question( page ) ).toContainText( title + '.png' );
			await answer( page, 'Don\'t upload it' );
			await expect( question( page ) ).toHaveCount( 0 );
			expect( await featured() ).toBe( second );

			await drop( image( title + '-used', title ) );
			await answer( page, 'Use the existing image' );
			await expect.poll( featured ).toBe( first );
			expect( uploads.sent ).toBe( 2 );

			await drop( image( title + '-copy', title ) );
			await answer( page, 'Upload a copy anyway' );
			await expect.poll( featured ).toBeGreaterThan( second );
			await expect( question( page ) ).toHaveCount( 0 );
			expect( library( title ) ).toEqual( [ title, title + '-copy', title + '-other' ] );
			expect( uploads.sent ).toBe( 3 );
		} );

		test( 'one dropped there becomes the featured image also when a click into the text takes the button away before its check is done', async ( { page } ) => {
			const title = fresh( 'left' );
			const uploads = countUploads( page );
			const featured = featuredIn( page );
			const saving = () => page.evaluate( () => window.wp.data.select( 'core/editor' ).isPostSavingLocked() );
			const dropAndLeave = async function ( file ) {
				const letGo = await holdChecks( page );
				await showFeatured( page );
				await dropOn( page, FEATURED, file );
				await expect.poll( saving, 'the post can\'t be published without it' ).toBe( true );
				await addBlock( page, 'core/paragraph' );
				await expect( page.locator( FEATURED ) ).toHaveCount( 0 );
				letGo();
			};

			await dropAndLeave( image( title ) );
			await expect.poll( featured ).toBeGreaterThan( 0 );
			const first = await featured();
			await dropAndLeave( image( title + '-other' ) );
			await expect.poll( featured ).toBeGreaterThan( first );
			await dropAndLeave( image( title + '-used', title ) );
			await answer( page, 'Use the existing image' );
			await expect.poll( featured ).toBe( first );
			await expect.poll( saving ).toBe( false );
			expect( library( title ) ).toEqual( [ title, title + '-other' ] );
			expect( uploads.sent ).toBe( 2 );
		} );

		test( 'one dropped on another field of that kind that is no longer there isn\'t lost without a word', async ( { page } ) => {
			const title = fresh( 'gone' );
			const uploads = countUploads( page );
			await page.evaluate( () => document.body.insertAdjacentHTML( 'beforeend', '<fieldset id="gone" data-field-id="cover"><div class="media-edit__picker-button"><div></div></div></fieldset>' ) );
			const letGo = await holdChecks( page );
			await dropOn( page, '#gone .media-edit__picker-button div', image( title ) );
			await page.evaluate( () => document.getElementById( 'gone' ).remove() );
			letGo();
			await expect( page.locator( '.components-snackbar', { hasText: `${ title }.png was not uploaded` } ) ).toBeVisible();
			expect( library( title ) ).toEqual( [] );
			expect( uploads.sent ).toBe( 0 );
		} );
	} );

	test.describe( `Slow checks, ${ route }`, () => {
		test.use( { baseURL: address } );

		// All at the same time, because each waits out the plugin's 15 seconds.
		test( 'one that is never answered, answered too late or stuck in the browser lets the upload through', async ( { page, context } ) => {
			const title = fresh( 'slow' );
			await open( page, screens[ 'Media Library' ] );
			await pick( page, screens[ 'Media Library' ], image( title ) );
			await expect( screens[ 'Media Library' ].arrived( page, title ) ).toHaveCount( 1 );

			const never = ( slow ) => slow.route( checks, () => {} );
			let answered = Promise.resolve();
			const late = ( slow ) => slow.route( checks, ( request ) => {
				const send = () => request.fulfill( { json: { kind: 'exact', matches: [ { id: 1, name: 'late.png' } ], sure: true } } );
				answered = new Promise( ( done ) => setTimeout( done, 17000 ) ).then( send ).catch( () => {} );
			} );
			// The plugin opens the picture first; WordPress opens it again, later, for the smaller sizes.
			const stuck = ( slow ) => slow.addInitScript( () => {
				const { createImageBitmap } = window;
				window.createImageBitmap = () => {
					window.createImageBitmap = createImageBitmap;
					return new Promise( () => {} );
				};
			} );
			const [ first, second ] = address === url ? [ late, stuck ] : [ stuck, late ];

			const titles = [ title ];
			const waiting = [];
			for ( const [ name, slowly ] of [ [ 'Media Library', never ], [ 'Add New Media File', never ], [ 'Media Library', first ], [ 'Add New Media File', second ] ] ) {
				const slow = await context.newPage();
				await slowly( slow );
				await open( slow, screens[ name ] );
				const uploads = countUploads( slow );
				const mine = `${ title }-${ titles.length }`;
				titles.push( mine );
				// The picture is in the library: had its check been finished, there would be a question.
				await pick( slow, screens[ name ], image( mine, title ) );
				await expect( slow.getByText( 'Checking for duplicates…' ) ).toBeVisible();
				expect( uploads.sent ).toBe( 0 );
				waiting.push( expect( screens[ name ].arrived( slow, mine ) ).toHaveCount( 1, { timeout: 90000 } )
					.then( () => answered )
					.then( () => expect( question( slow ) ).toHaveCount( 0 ) )
					.then( () => expect( uploads.sent ).toBe( 1 ) ) );
			}

			await openEditor( page );
			await never( page );
			const uploads = countUploads( page );
			titles.push( `${ title }-${ titles.length }` );
			await uploadIn( addBlock( page, 'core/image' ), image( titles.at( -1 ), title ) );
			await Promise.all( waiting );
			await expect.poll( () => imageBlocks( page ), { timeout: 90000 } ).toEqual( [ expect.any( Number ) ] );
			expect( uploads.sent ).toBe( 1 );
			expect( library( title ) ).toEqual( titles );
		} );
	} );
}

for ( const [ name, screen ] of Object.entries( screens ) ) {
	test( `${ name }: files added while an earlier one is still being sent each arrive once`, async ( { page } ) => {
		const start = fresh( 'second' );
		const titles = [ 1, 2, 3, 4, 5, 6 ].map( ( number ) => `${ start }-${ number }` );
		await open( page, screen );
		// plupload queues new files one by one and announces them together; an upload that ends in between makes it go on
		// to the next file in the queue. The queueing is slowed down here and the first upload held, so it always does.
		await page.evaluate( () => {
			const uploader = window.uploader || window.wp.media.frame.uploader.uploader.uploader;
			window.plupload.addFileFilter( 'one_by_one', ( wait, file, done ) => setTimeout( done, wait, true ) );
			uploader.settings.filters.one_by_one = 100;
			// A plugin may empty the queue when an upload is complete. The new files aren't part of that one.
			uploader.bind( 'UploadComplete', ( up ) => up.splice() );
			window.inQueue = () => uploader.files.length;
		} );
		const uploads = countUploads( page );
		await page.route( '**/async-upload.php', async ( request ) => {
			const response = await request.fetch();
			await page.waitForFunction( () => window.inQueue() > 3 );
			await request.fulfill( { response } );
		}, { times: 1 } );
		await pick( page, screen, textFile( start ) );
		await expect.poll( () => uploads.sent ).toBe( 1 );
		await pick( page, screen, ...titles.map( ( title ) => image( title ) ) );
		for ( const title of titles ) {
			await expect( screen.arrived( page, title ) ).toHaveCount( 1 );
		}
		await expect( question( page ) ).toHaveCount( 0 );
		expect( library( start ) ).toEqual( [ start ].concat( titles ) );
		expect( uploads.sent ).toBe( 7 );
	} );
}

test( 'an upload field that a plugin made with WordPress\'s uploader gets the image the library had', async ( { page } ) => {
	const title = fresh( 'field' );
	const screen = screens[ 'Media Library' ];
	await open( page, screen );
	await page.evaluate( () => {
		const box = document.body.appendChild( document.createElement( 'div' ) );
		box.innerHTML = '<button id="own-field" type="button" style="position:fixed;top:40px;left:200px;z-index:99999">Pictures</button>';
		window.inField = [];
		new window.wp.Uploader( { container: window.jQuery( box ), browser: window.jQuery( '#own-field' ), added: ( attachment ) => window.inField.push( attachment ) } );
	} );
	const inField = () => page.evaluate( () => window.inField.map( ( attachment ) => attachment.get( 'title' ) ) );
	const uploads = countUploads( page );
	await pick( page, { button: '#own-field' }, image( title ) );
	await expect.poll( inField ).toEqual( [ title ] );
	await pick( page, { button: '#own-field' }, image( title + '-again', title ) );
	await answer( page, 'Use the existing image' );
	await expect.poll( inField ).toEqual( [ title, title ] );
	expect( library( title ) ).toEqual( [ title ] );
	expect( uploads.sent ).toBe( 1 );
} );

test( 'the question has no accessibility violation, fits a narrow screen and is answered from the keyboard', async ( { page } ) => {
	const title = fresh( 'keyboard' );
	await page.setViewportSize( { width: 320, height: 640 } );
	await open( page, screens[ 'Media Library' ] );
	const uploads = countUploads( page );
	// One picture twice in one upload: the second is asked about, although the first isn't in the library yet. The first
	// is held back until then, or on a slow machine it could be there already.
	let letGo;
	const held = new Promise( ( resolve ) => {
		letGo = resolve;
	} );
	await page.route( ( address ) => uploadsTo.test( decodeURIComponent( address.href ) ), async ( request ) => {
		await held;
		await request.continue();
	} );
	await pick( page, screens[ 'Media Library' ], image( title ), image( title + '-twice', title ) );
	await expect( question( page ) ).toContainText( 'You picked this image twice' );
	letGo();
	// Keys meant for something being typed when the question opened answer nothing.
	await expect( question( page ).getByRole( 'heading', { level: 2 } ) ).toBeFocused();
	await page.keyboard.press( 'Space' );
	await page.keyboard.press( 'Enter' );
	for ( const words of [ 'Upload a copy anyway', 'Don\'t upload it' ] ) {
		await page.keyboard.press( 'Tab' );
		await expect( question( page ).getByRole( 'button', { name: words } ) ).toBeFocused();
	}
	await page.keyboard.press( 'Enter' );
	await expect( question( page ) ).toHaveCount( 0 );
	await expect( screens[ 'Media Library' ].arrived( page, title ) ).toHaveCount( 1 );

	await pick( page, screens[ 'Media Library' ], image( title + '-again', title ) );
	await expect( page.getByRole( 'dialog', { name: 'This image is already in your media library' } ) ).toBeVisible();
	const { violations } = await new AxeBuilder( { page } ).include( 'dialog.honeill-mdg-dialog' ).withTags( [ 'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa' ] ).analyze();
	expect( violations.map( ( violation ) => `${ violation.id } at ${ violation.nodes.map( ( node ) => node.target ).join( ', ' ) }` ) ).toEqual( [] );
	expect( await question( page ).evaluate( ( dialog ) => dialog.scrollWidth <= dialog.clientWidth && dialog.getBoundingClientRect().right <= window.innerWidth ), 'nothing is cut off at 320 pixels' ).toBe( true );
	await expect( question( page ).getByRole( 'heading', { level: 2 } ) ).toBeFocused();
	for ( const words of [ 'Use the existing image', 'Upload a copy anyway', 'Don\'t upload it' ] ) {
		await page.keyboard.press( 'Tab' );
		await expect( page.getByRole( 'button', { name: words } ) ).toBeFocused();
	}
	await page.keyboard.press( 'Escape' );
	await expect( question( page ) ).toHaveCount( 0 );
	expect( library( title ) ).toEqual( [ title ] );
	expect( uploads.sent ).toBe( 1 );
} );

const settings = '/wp-admin/upload.php?page=honeill-media-duplicate-guard';

test( 'images from before the plugin was there are recognised once it has got to know the library', async ( { page } ) => {
	const title = fresh( 'before' );
	const { name, buffer } = image( title );
	fs.writeFileSync( path.join( dir, name ), buffer );
	wp( 'plugin', 'deactivate', plugin.slug );
	wp( 'media', 'import', path.join( dir, name ) );
	// Without the step it books in the background, which could be done before the screen is open.
	wp( 'eval', `activate_plugin( '${ plugin.slug }/${ plugin.slug }.php' ); wp_clear_scheduled_hook( 'honeill_mdg_catch_up' );` );

	await page.goto( settings );
	await expect( page.getByText( 'Finished. Every new upload is now checked against your media library.' ) ).toBeVisible();
	await page.goto( settings );
	await expect( page.getByText( /^New uploads are checked against all \d+ images in your media library\.$/ ) ).toBeVisible();

	await open( page, screens[ 'Media Library' ] );
	await pick( page, screens[ 'Media Library' ], image( title + '-again', title ) );
	await expect( question( page ) ).toContainText( title + '.png' );
	await answer( page, 'Don\'t upload it' );
} );

test( 'an image is still recognised when its file was optimised, and counted when its file has left the server', async ( { page } ) => {
	const title = fresh( 'changed' );
	const screen = screens[ 'Media Library' ];
	await open( page, screen );
	await pick( page, screen, image( title ) );
	await expect( screen.arrived( page, title ) ).toHaveCount( 1 );
	const id = await screen.arrived( page, title ).getAttribute( 'data-id' );
	const file = wp( 'eval', `$file = get_attached_file( ${ id } ); imagepng( imagecreatefrompng( $file ), $file, 1 ); echo $file;` );
	await pick( page, screen, image( title + '-again', title ) );
	await expect( question( page ) ).toContainText( 'You may already have this image' );
	await expect( question( page ) ).toContainText( title + '.png' );
	await answer( page, 'Don\'t upload it' );

	const checkedAgainst = ( words ) => page.getByText( new RegExp( `^New uploads are checked against ${ words } images in your media library\\.` ) );
	fs.renameSync( file, file + '.elsewhere' );
	wp( 'eval', `Honeill_MDG_Fingerprints::size( ${ id } );` );
	await page.goto( settings );
	await expect( checkedAgainst( '\\d+ of the \\d+' ) ).toBeVisible();
	fs.renameSync( file + '.elsewhere', file );
	wp( 'plugin', 'deactivate', plugin.slug );
	wp( 'plugin', 'activate', plugin.slug );
	wp( 'honeill-mdg', 'fingerprint' );
	await page.goto( settings );
	await expect( checkedAgainst( 'all \\d+' ) ).toBeVisible();
} );

test( 'settings are saved, and an image left out in them is no longer asked about', async ( { page } ) => {
	const title = fresh( 'left-out' );
	await open( page, screens[ 'Media Library' ] );
	await pick( page, screens[ 'Media Library' ], image( title ) );
	await expect( screens[ 'Media Library' ].arrived( page, title ) ).toHaveCount( 1 );
	const id = await screens[ 'Media Library' ].arrived( page, title ).getAttribute( 'data-id' );

	await page.goto( settings );
	await page.getByLabel( 'Visual match strictness' ).fill( '4' );
	await page.getByLabel( 'Folders to leave out' ).fill( '/2019/03/\n../secret' );
	await page.getByLabel( 'File types to leave out' ).fill( '.GIF, svg' );
	await page.getByLabel( 'Images to leave out' ).fill( id );
	await page.getByRole( 'button', { name: 'Save settings' } ).click();
	await expect( page.locator( '.notice-success' ) ).toContainText( 'Settings saved.' );
	await page.goto( settings );
	await expect( page.getByLabel( 'Visual match strictness' ) ).toHaveValue( '4' );
	await expect( page.getByLabel( 'Folders to leave out' ) ).toHaveValue( '2019/03' );
	await expect( page.getByLabel( 'File types to leave out' ) ).toHaveValue( 'gif, svg' );
	await expect( page.getByLabel( 'Images to leave out' ) ).toHaveValue( id );

	await open( page, screens[ 'Media Library' ] );
	await pick( page, screens[ 'Media Library' ], image( title + '-again', title ) );
	await expect( screens[ 'Media Library' ].arrived( page, title + '-again' ) ).toHaveCount( 1 );
	await expect( question( page ) ).toHaveCount( 0 );
} );

test( 'with everything recorded, the log says what the plugin did and can be copied for support', async ( { page } ) => {
	await page.goto( settings + '&tab=diagnostics' );
	await page.getByLabel( 'What to record' ).selectOption( { label: 'Everything (debug, switches off after 24 hours)' } );
	await page.getByRole( 'button', { name: 'Save', exact: true } ).click();
	await expect( page.locator( '.notice-success' ) ).toContainText( 'Logging level saved.' );

	wp( 'option', 'update', 'honeill_mdg_caught_up', '0' );
	wp( 'honeill-mdg', 'fingerprint' );

	await page.goto( settings + '&tab=diagnostics' );
	await expect( page.getByLabel( 'What to record' ) ).toHaveValue( '4' );
	await expect( page.locator( 'table.widefat tbody tr' ).first() ).toContainText( 'Every image in the media library has a fingerprint.' );
	await expect( page.locator( '#honeill-mdg-log-export' ) ).toHaveValue( /^HONeill Media Duplicate Guard \d+\.\d+\.\d+, WordPress .+, PHP .+\n.+Every image in the media library has a fingerprint\./ );
} );
