/* global plupload, wpUploaderInit, fileQueued, uploadSuccess */

/**
 * Asks about an image before it is uploaded, when the media library already has it.
 *
 * WordPress has two ways in: plupload (the Media Library, the media pop-up, Add New Media File) and the block
 * editor's mediaUpload setting. Since WordPress 7.2 a script of its own takes files from plupload at priority
 * 100 and uploads them another way, so this one binds at 1000: it takes every new image out of the queue,
 * checks it, and puts back the ones to upload, which then go wherever they would have gone.
 *
 * If a check fails or takes too long, the upload goes ahead.
 */
( function ( wp ) {
	'use strict';

	if ( window.honeillMdg || ! wp || ! wp.apiFetch || ! window.HTMLDialogElement ) {
		return;
	}

	const { __, _n, sprintf } = wp.i18n;
	const ROUTE = '/honeill-media-duplicate-guard/v1/';
	const HASH_LIMIT = 256 * 1024 * 1024;
	const DECODE_LIMIT = 100 * 1024 * 1024;
	const PATIENCE = 15000;
	const COPY_WIDTH = 300;

	// Files already dealt with: they pass straight through when WordPress hands them on.
	const passed = new WeakSet();

	function needsCheck( file ) {
		return Boolean( file ) && ! passed.has( file ) && file.size > 0 &&
			( /^image\//.test( file.type || '' ) || /\.hei[cf]$/i.test( file.name || '' ) );
	}

	/** '' when the browser can't: crypto.subtle only exists on https addresses. */
	async function sha256( file ) {
		if ( ! window.crypto || ! window.crypto.subtle || file.size > HASH_LIMIT ) {
			return '';
		}
		const digest = await window.crypto.subtle.digest( 'SHA-256', await file.arrayBuffer() );
		return Array.from( new Uint8Array( digest ), ( byte ) => byte.toString( 16 ).padStart( 2, '0' ) ).join( '' );
	}

	/** A copy a few hundred pixels wide, for the look-alike check. Null for a type this browser can't open. */
	async function smallCopy( file ) {
		if ( file.size > DECODE_LIMIT ) {
			return null;
		}
		const picture = await window.createImageBitmap( file );
		const size = { width: picture.width, height: picture.height };
		const scale = Math.min( 1, COPY_WIDTH / Math.max( size.width, size.height ) );
		const width = Math.max( 1, Math.round( size.width * scale ) );
		const height = Math.max( 1, Math.round( size.height * scale ) );
		let source = picture;
		let canvas;
		// Halving at most each time averages every pixel, which one big step doesn't in every browser.
		do {
			canvas = document.createElement( 'canvas' );
			canvas.width = Math.max( width, Math.ceil( source.width / 2 ) );
			canvas.height = Math.max( height, Math.ceil( source.height / 2 ) );
			const context = canvas.getContext( '2d' );
			context.imageSmoothingQuality = 'high';
			context.drawImage( source, 0, 0, canvas.width, canvas.height );
			source = canvas;
		} while ( canvas.width > width || canvas.height > height );
		picture.close();
		const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
		const blob = await new Promise( ( resolve ) => canvas.toBlob( resolve, type, 0.92 ) );
		return blob ? { blob, name: type === 'image/jpeg' ? 'copy.jpg' : 'copy.png', ...size } : null;
	}

	async function check( file ) {
		const [ sha, copy ] = await Promise.all( [
			sha256( file ).catch( () => '' ),
			smallCopy( file ).catch( () => null ),
		] );
		const result = { kind: 'none', matches: [], sha, copy };
		if ( ! sha && ! copy ) {
			return result;
		}
		const body = new FormData();
		body.append( 'size', file.size );
		body.append( 'sha256', sha );
		if ( copy ) {
			body.append( 'image', copy.blob, copy.name );
		}
		const stop = new AbortController();
		const timer = setTimeout( () => stop.abort(), PATIENCE );
		try {
			const answer = await wp.apiFetch( { path: ROUTE + 'check', method: 'POST', body, signal: stop.signal } );
			return Object.assign( result, answer );
		} catch ( error ) {
			return result;
		} finally {
			clearTimeout( timer );
		}
	}

	// --- What is said on screen ---

	function el( tag, attributes, ...children ) {
		const node = document.createElement( tag );
		Object.entries( attributes || {} ).forEach( ( [ name, value ] ) => {
			if ( value !== false && value !== null && value !== undefined ) {
				node.setAttribute( name, value === true ? '' : value );
			}
		} );
		node.append( ...children.filter( ( child ) => child !== null && child !== undefined && child !== '' ) );
		return node;
	}

	let status;
	let statusTimer;

	/** A small line in the corner, read out by screen readers. '' hides it; `seconds` hides it later. */
	function say( text, seconds ) {
		if ( ! status ) {
			status = el( 'div', { class: 'honeill-mdg-status', role: 'status' } );
			document.body.append( status );
		}
		clearTimeout( statusTimer );
		status.textContent = text;
		if ( seconds ) {
			statusTimer = setTimeout( () => say( '' ), seconds * 1000 );
		}
	}

	function sizeText( bytes ) {
		const mb = bytes / 1048576;
		const locale = document.documentElement.lang || undefined;
		return mb >= 1 ?
			/* translators: %s: a number of megabytes. */
			sprintf( __( '%s MB', 'honeill-media-duplicate-guard' ), mb.toLocaleString( locale, { maximumFractionDigits: 1 } ) ) :
			/* translators: %s: a number of kilobytes. */
			sprintf( __( '%s KB', 'honeill-media-duplicate-guard' ), Math.max( 1, Math.round( bytes / 1024 ) ).toLocaleString( locale ) );
	}

	function dimensions( width, height ) {
		/* translators: 1: width, 2: height, in pixels. */
		return width && height ? sprintf( __( '%1$d × %2$d pixels', 'honeill-media-duplicate-guard' ), width, height ) : '';
	}

	function details( name, ...facts ) {
		return el( 'span', { class: 'honeill-mdg-details' }, el( 'strong', {}, name ), ...facts.filter( Boolean ).map( ( fact ) => el( 'span', {}, fact ) ) );
	}

	function picture( url ) {
		const image = el( 'img', { src: url, alt: '' } );
		// A type the browser can't show (HEIC outside Safari): the name and size are enough.
		image.addEventListener( 'error', () => image.remove() );
		return el( 'span', { class: 'honeill-mdg-picture' }, image );
	}

	const WORDS = {
		exact: () => ( {
			title: __( 'This image is already in your media library', 'honeill-media-duplicate-guard' ),
			intro: __( 'The two files are exactly the same.', 'honeill-media-duplicate-guard' ),
			upload: __( 'Upload a copy anyway', 'honeill-media-duplicate-guard' ),
			all: __( 'Do this for every duplicate in this upload', 'honeill-media-duplicate-guard' ),
		} ),
		similar: () => ( {
			title: __( 'You may already have this image', 'honeill-media-duplicate-guard' ),
			intro: __( 'It looks the same as one in your media library, perhaps at another size or in another format. Compare them before you choose.', 'honeill-media-duplicate-guard' ),
			upload: __( 'Upload it anyway', 'honeill-media-duplicate-guard' ),
			all: __( 'Do this for every look-alike in this upload', 'honeill-media-duplicate-guard' ),
		} ),
		twice: () => ( {
			title: __( 'You picked this image twice', 'honeill-media-duplicate-guard' ),
			intro: __( 'Another file in this upload is exactly the same, and it is being uploaded already.', 'honeill-media-duplicate-guard' ),
			upload: __( 'Upload a copy anyway', 'honeill-media-duplicate-guard' ),
			all: __( 'Do this for every repeated file in this upload', 'honeill-media-duplicate-guard' ),
		} ),
	};

	/** The question. Resolves to { action: 'use' | 'upload' | 'skip', id, all }. Escape means "don't upload it". */
	function ask( file, result, more ) {
		return new Promise( ( resolve ) => {
			const words = WORDS[ result.kind ]();
			const url = URL.createObjectURL( file );
			const several = result.matches.length > 1;
			const copy = result.copy || {};

			const mine = el( 'div', { class: 'honeill-mdg-mine' },
				el( 'h3', {}, __( 'Your file', 'honeill-media-duplicate-guard' ) ),
				picture( url ),
				details( file.name || __( 'Pasted image', 'honeill-media-duplicate-guard' ), dimensions( copy.width, copy.height ), sizeText( file.size ) )
			);

			const theirs = result.matches.map( ( match, index ) => {
				/* translators: %s: a date. */
				const facts = details( match.name, dimensions( match.width, match.height ), sprintf( __( 'Uploaded %s', 'honeill-media-duplicate-guard' ), match.date ) );
				return el( several ? 'label' : 'div', { class: 'honeill-mdg-match' },
					several ? el( 'input', { type: 'radio', name: 'honeill-mdg-match', value: match.id, checked: index === 0 } ) : null,
					match.thumbnail ? picture( match.thumbnail ) : null,
					facts
				);
			} );
			const existing = theirs.length ? el( several ? 'fieldset' : 'div', { class: 'honeill-mdg-theirs' },
				el( several ? 'legend' : 'h3', {}, several ? __( 'In your media library: choose the one to use', 'honeill-media-duplicate-guard' ) : __( 'In your media library', 'honeill-media-duplicate-guard' ) ),
				...theirs
			) : null;

			const every = more ? el( 'input', { type: 'checkbox' } ) : null;
			const button = ( action, label, primary ) => el( 'button', { type: 'button', class: 'button' + ( primary ? ' button-primary' : '' ), 'data-action': action }, label );
			const dialog = el( 'dialog', { class: 'honeill-mdg-dialog', 'aria-labelledby': 'honeill-mdg-title', 'aria-describedby': 'honeill-mdg-intro' },
				el( 'h2', { id: 'honeill-mdg-title' }, words.title ),
				el( 'p', { id: 'honeill-mdg-intro' }, words.intro ),
				el( 'div', { class: 'honeill-mdg-compare' }, mine, existing ),
				every ? el( 'p', {}, el( 'label', {}, every, ' ' + words.all ) ) : null,
				el( 'div', { class: 'honeill-mdg-buttons' },
					existing ? button( 'use', __( 'Use the existing image', 'honeill-media-duplicate-guard' ), true ) : null,
					button( 'upload', words.upload ),
					button( 'skip', __( 'Don\'t upload it', 'honeill-media-duplicate-guard' ), ! existing )
				)
			);

			let action = 'skip';
			dialog.addEventListener( 'click', ( event ) => {
				const pressed = event.target.closest( '[data-action]' );
				if ( pressed ) {
					action = pressed.dataset.action;
					dialog.close();
				}
			} );
			// The media pop-up and the block editor act on keys pressed anywhere in the page.
			dialog.addEventListener( 'keydown', ( event ) => event.stopPropagation() );
			dialog.addEventListener( 'close', () => {
				const chosen = dialog.querySelector( '[name="honeill-mdg-match"]:checked' );
				const id = chosen ? Number( chosen.value ) : ( result.matches[ 0 ] || {} ).id;
				dialog.remove();
				URL.revokeObjectURL( url );
				resolve( { action, id, all: Boolean( every && every.checked ) } );
			} );
			document.body.append( dialog );
			dialog.showModal();
			dialog.querySelector( '.button-primary' ).focus();
		} );
	}

	// --- Working through an upload ---

	let turn = Promise.resolve();

	/**
	 * Checks files in order and asks where needed. One upload at a time, so there is only ever one question.
	 *
	 * @param {File[]}   files
	 * @param {Function} [each] Called with (file, decision) as soon as each file is decided.
	 * @return {Promise<Object[]>} A decision per file.
	 */
	function review( files, each ) {
		const run = turn.then( () => work( files, each || ( () => {} ) ) );
		turn = run.catch( () => {} );
		return run;
	}

	async function work( files, each ) {
		const decisions = [];
		const remembered = {};
		const uploading = new Set();
		const total = files.filter( needsCheck ).length;
		let checked = 0;
		// Said only when it takes long enough to wonder about.
		let slow = false;
		const progress = () => slow && say( total > 1 ?
			/* translators: 1: number checked, 2: how many images. */
			sprintf( __( 'Checking for duplicates: %1$d of %2$d images', 'honeill-media-duplicate-guard' ), Math.min( checked + 1, total ), total ) :
			__( 'Checking for duplicates…', 'honeill-media-duplicate-guard' ) );
		const timer = setTimeout( () => {
			slow = true;
			progress();
		}, 500 );

		for ( const file of files ) {
			let decision = { action: 'upload' };
			if ( needsCheck( file ) ) {
				progress();
				const result = await check( file );
				checked++;
				if ( result.kind === 'none' && result.sha && uploading.has( result.sha ) ) {
					result.kind = 'twice';
				}
				if ( WORDS[ result.kind ] ) {
					const before = remembered[ result.kind ];
					if ( ! before ) {
						clearTimeout( timer );
						say( '' );
					}
					decision = before ? { action: before, id: ( result.matches[ 0 ] || {} ).id } : await ask( file, result, checked < total );
					slow = true;
					if ( decision.all ) {
						remembered[ result.kind ] = decision.action;
					}
					wp.apiFetch( { path: ROUTE + 'chosen', method: 'POST', data: { choice: decision.action, kind: result.kind === 'similar' ? 'similar' : 'exact', size: file.size } } ).catch( () => {} );
				}
				if ( decision.action === 'upload' && result.sha ) {
					uploading.add( result.sha );
				}
			}
			if ( decision.action === 'upload' ) {
				passed.add( file );
			}
			decisions.push( decision );
			each( file, decision );
		}

		clearTimeout( timer );
		const kept = decisions.filter( ( decision ) => decision.action !== 'upload' ).length;
		/* translators: %d: number of images. */
		say( kept ? sprintf( _n( '%d image was not uploaded.', '%d images were not uploaded.', kept, 'honeill-media-duplicate-guard' ), kept ) : '', 6 );
		return decisions;
	}

	// --- Media Library, media pop-up, Add New Media File ---

	function guardUploader( up, useExisting ) {
		if ( ! up || up.honeillMdg ) {
			return;
		}
		up.honeillMdg = true;
		up.bind( 'FilesAdded', function ( uploader, queued ) {
			const files = queued.filter( ( file ) => file.status !== plupload.FAILED );
			const natives = files.map( ( file ) => file.getNative && file.getNative() );
			if ( natives.some( ( file ) => ! file ) || ! natives.some( needsCheck ) ) {
				return undefined;
			}
			files.forEach( ( file ) => uploader.removeFile( file ) );
			review( natives, function ( file, decision ) {
				if ( decision.action === 'upload' ) {
					uploader.addFile( file );
				} else if ( decision.action === 'use' ) {
					useExisting( decision.id, file, natives.length === 1 );
				}
			} );
			return false; // WordPress's own handlers see the files when they are added back
		}, null, 1000 );
	}

	/** As if the existing image had just finished uploading: WordPress then shows and selects it. */
	function useInFrame( id, file, only ) {
		const attachment = wp.media.attachment( id );
		attachment.fetch().done( function () {
			const queue = wp.Uploader.queue;
			queue.add( attachment );
			if ( queue.all( ( item ) => ! item.get( 'uploading' ) ) ) {
				queue.reset();
			}
			// The Media Library screen has nothing to select the image for, so it opens its details.
			const frame = wp.media.frame;
			if ( only && frame && wp.media.view.MediaFrame.Manage && frame instanceof wp.media.view.MediaFrame.Manage && ! frame.isModeActive( 'select' ) ) {
				frame.openEditAttachmentModal( attachment );
			}
		} );
	}

	/** Add New Media File: the existing image gets the row a finished upload gets. */
	function useInList( id, file ) {
		const row = { id: 'honeill-mdg-' + id + '-' + Date.now(), name: file.name };
		fileQueued( row );
		uploadSuccess( row, String( id ) );
	}

	if ( wp.Uploader && wp.media ) {
		const init = wp.Uploader.prototype.init;
		wp.Uploader.prototype.init = function () {
			init.apply( this, arguments );
			const params = ( this.uploader && this.uploader.settings.multipart_params ) || {};
			// Other uploads made with the same tool (a plugin's own import) are left alone.
			if ( params.action === 'upload-attachment' ) {
				guardUploader( this.uploader, useInFrame );
			}
		};
	}

	if ( typeof wpUploaderInit === 'object' && wpUploaderInit ) {
		const init = wpUploaderInit.init;
		if ( typeof init === 'function' ) {
			wpUploaderInit.init = function ( up ) {
				init.apply( this, arguments );
				guardUploader( up, useInList );
			};
		} else {
			const postInit = init && init.PostInit;
			wpUploaderInit.init = Object.assign( {}, init, {
				PostInit( up ) {
					if ( typeof postInit === 'function' ) {
						postInit.apply( this, arguments );
					}
					guardUploader( up, useInList );
				},
			} );
		}
	}

	// --- Block editor ---

	/** An attachment from the REST API in the shape an upload hands to a block. */
	async function mediaForBlock( id ) {
		const path = '/wp/v2/media/' + id;
		// An author can use someone else's image but not edit it, and only an editor is given the raw text.
		const item = await wp.apiFetch( { path: path + '?context=edit' } ).catch( () => wp.apiFetch( { path } ) );
		const text = ( field ) => ( field && field.raw ) || '';
		return Object.assign( {}, item, { alt: item.alt_text, caption: text( item.caption ), title: text( item.title ), url: item.source_url } );
	}

	function guardMediaUpload( original ) {
		// Since WordPress 7.1 the setting can be one that reports each file by itself; otherwise every call
		// has the whole list so far, so the existing images have to be in each.
		const oneByOne = Boolean( original.__isMediaUploadInterceptor );

		const guarded = function ( args ) {
			const files = Array.from( args.filesList || [] );
			if ( args.isTransportOnly || ( args.multiple === false && files.length > 1 ) || ! files.some( needsCheck ) ) {
				return original( args );
			}
			review( files ).then( async function ( decisions ) {
				const changed = args.onFileChange || ( () => {} );
				const succeeded = args.onSuccess || ( () => {} );
				const existing = [];
				const uploads = [];
				for ( let i = 0; i < files.length; i++ ) {
					const media = decisions[ i ].action === 'use' ? await mediaForBlock( decisions[ i ].id ).catch( () => null ) : null;
					if ( media ) {
						existing.push( media );
					} else if ( decisions[ i ].action === 'skip' ) {
						if ( args.onError ) {
							/* translators: %s: file name. */
							args.onError( sprintf( __( '%s was not uploaded.', 'honeill-media-duplicate-guard' ), files[ i ].name || __( 'Pasted image', 'honeill-media-duplicate-guard' ) ) );
						}
					} else {
						passed.add( files[ i ] );
						uploads.push( files[ i ] );
					}
				}

				if ( existing.length && ( oneByOne || ! uploads.length ) ) {
					( oneByOne ? existing.map( ( media ) => [ media ] ) : [ existing ] ).forEach( function ( list ) {
						changed( list );
						succeeded( list );
					} );
				}
				if ( uploads.length ) {
					original( Object.assign( {}, args, { filesList: uploads }, existing.length && ! oneByOne ? {
						onFileChange: ( list ) => changed( existing.concat( list ) ),
					} : {} ) );
				} else if ( existing.length && args.onBatchSuccess ) {
					args.onBatchSuccess();
				}
			} );
			return undefined;
		};

		return Object.assign( guarded, original, { honeillMdg: true } );
	}

	/** The editor writes its settings again whenever they change, so this looks after every change. */
	function watchEditor() {
		const store = wp.data && wp.data.select( 'core/block-editor' );
		if ( ! store || ! store.getSettings ) {
			return;
		}
		const guard = function () {
			const { mediaUpload } = store.getSettings();
			if ( mediaUpload && ! mediaUpload.honeillMdg ) {
				wp.data.dispatch( 'core/block-editor' ).updateSettings( { mediaUpload: guardMediaUpload( mediaUpload ) } );
			}
		};
		wp.data.subscribe( guard );
		guard();
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', watchEditor );
	} else {
		watchEditor();
	}

	window.honeillMdg = { review };
} )( window.wp );
