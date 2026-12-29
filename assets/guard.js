/* global plupload, wpUploaderInit, fileQueued, uploadSuccess */

/**
 * Asks about an image before it is uploaded, when the media library already has it.
 *
 * WordPress has three ways in: plupload (the Media Library, the media pop-up, Add New Media File), the block
 * editor's mediaUpload setting and, since 7.2, what is dropped on its media field. Since WordPress 7.2 a script of
 * its own takes files from plupload at priority 100 and uploads them another way, so this one binds at 1000: it
 * takes every new image out of the queue, checks it, and puts back the ones to upload, which then go wherever they
 * would have gone.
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
	const OUT_OF_TIME = new Error( 'Out of time.' );
	const COPY_WIDTH = 300;
	const NOT_READY = 0; // none of plupload's own file states

	// Files already dealt with: they pass straight through when WordPress hands them on.
	const passed = new WeakSet();

	// Where a file was in the folder it was dropped with. plupload notes it beside the file, and folder plugins go by it.
	const paths = new WeakMap();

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

	/** Waits for `work`, but never longer than PATIENCE: then it rejects, and aborts the signal `work` was given. */
	function inTime( work ) {
		const stop = new AbortController();
		let timer;
		const late = new Promise( ( resolve, reject ) => {
			timer = setTimeout( () => {
				reject( OUT_OF_TIME );
				stop.abort();
			}, PATIENCE );
		} );
		return Promise.race( [ work( stop.signal ), late ] ).finally( () => clearTimeout( timer ) );
	}

	/** The post this page edits, or 0. Where media have a language, the site offers only images in the one of that post. */
	const editedPost = () => parseInt( ( ( ( ( wp.media || {} ).view || {} ).settings || {} ).post || {} ).id, 10 ) || 0;

	/** What the site knows about an image. Never fails: what can't be found out in time is "none", which lets the upload through. */
	async function check( file ) {
		const result = { kind: 'none', matches: [], sha: '', copy: null };
		await inTime( async function ( signal ) {
			[ result.sha, result.copy ] = await Promise.all( [
				sha256( file ).catch( () => '' ),
				smallCopy( file ).catch( () => null ),
			] );
			if ( ! result.sha && ! result.copy ) {
				return;
			}
			const body = new FormData();
			body.append( 'size', file.size );
			body.append( 'sha256', result.sha );
			body.append( 'post', editedPost() );
			if ( result.copy ) {
				body.append( 'image', result.copy.blob, result.copy.name );
			}
			Object.assign( result, await wp.apiFetch( { path: ROUTE + 'check', method: 'POST', body, signal } ) );
		} ).catch( ( error ) => {
			result.late = error === OUT_OF_TIME;
		} );
		return Object.assign( {}, result ); // a copy: work that was given up on can still finish and fill in the original
	}

	/** Runs what can fail for reasons of its own (WordPress, another plugin), so that an error with one file never stops the others. */
	function attempt( run ) {
		try {
			run();
		} catch ( error ) {
			window.console.error( error );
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

	/** The question. Resolves to { action: 'use' | 'upload' | 'skip', id, all }. Escape means "don't upload it", for this file only. */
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

			const title = el( 'h2', { id: 'honeill-mdg-title', tabindex: -1 }, words.title );
			const every = more ? el( 'input', { type: 'checkbox' } ) : null;
			const button = ( action, label, primary ) => el( 'button', { type: 'button', class: 'button' + ( primary ? ' button-primary' : '' ), 'data-action': action }, label );
			const dialog = el( 'dialog', { class: 'honeill-mdg-dialog', 'aria-labelledby': 'honeill-mdg-title', 'aria-describedby': 'honeill-mdg-intro' },
				title,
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
			let all = false;
			dialog.addEventListener( 'click', ( event ) => {
				const pressed = event.target.closest( '[data-action]' );
				if ( pressed ) {
					action = pressed.dataset.action;
					all = Boolean( every && every.checked );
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
				resolve( { action, id, all } );
			} );
			document.body.append( dialog );
			dialog.showModal();
			title.focus(); // not a button: a key pressed while typing must not answer
		} );
	}

	// --- Working through an upload ---

	let turn = Promise.resolve();
	let current = null;

	/**
	 * What uploads share that arrive while others are still being dealt with: an answer given for the rest, the files
	 * on their way, and that the site doesn't answer. The block editor uploads each image of a gallery by itself, so
	 * without this a gallery would be as many uploads as it has images.
	 */
	function startBatch() {
		const batch = { uploads: 0, total: 0, checked: 0, kept: 0, late: false, slow: false, remembered: {}, uploading: new Set() };
		say( '' ); // a screen reader only reads out changes to a status that was there before them
		// Said only when it takes long enough to wonder about.
		batch.timer = setTimeout( function () {
			batch.slow = true;
			progress( batch );
		}, 500 );
		return batch;
	}

	function progress( batch ) {
		if ( batch.slow ) {
			say( batch.total > 1 ?
				/* translators: 1: number checked, 2: how many images. */
				sprintf( __( 'Checking for duplicates: %1$d of %2$d images', 'honeill-media-duplicate-guard' ), Math.min( batch.checked + 1, batch.total ), batch.total ) :
				__( 'Checking for duplicates…', 'honeill-media-duplicate-guard' ) );
		}
	}

	function endBatch( batch ) {
		current = null;
		clearTimeout( batch.timer );
		/* translators: %d: number of images. */
		say( batch.kept ? sprintf( _n( '%d image was not uploaded.', '%d images were not uploaded.', batch.kept, 'honeill-media-duplicate-guard' ), batch.kept ) : '', 6 );
	}

	/**
	 * Checks files in order and asks where needed. One upload at a time, so there is only ever one question.
	 *
	 * @param {File[]}   files
	 * @param {Function} [each] Called with (file, decision) as soon as each file is decided.
	 * @return {Promise<Object[]>} A decision per file.
	 */
	function review( files, each ) {
		const batch = current = current || startBatch();
		batch.uploads++;
		batch.total += files.filter( needsCheck ).length;
		const run = turn.then( () => work( files, each || ( () => {} ), batch ) );
		turn = run.catch( () => {} ).then( function () {
			batch.uploads--;
			if ( ! batch.uploads ) {
				attempt( () => endBatch( batch ) );
			}
		} );
		return run;
	}

	async function work( files, each, batch ) {
		const decisions = [];

		for ( const file of files ) {
			let decision = { action: 'upload' };
			try {
				// Once a check has run out of time the rest goes unchecked, or the waits would add up.
				if ( ! batch.late && needsCheck( file ) ) {
					progress( batch );
					const result = await check( file );
					batch.checked++;
					batch.late = result.late;
					if ( result.kind === 'none' && result.sha && batch.uploading.has( result.sha ) ) {
						result.kind = 'twice';
					}
					if ( WORDS[ result.kind ] ) {
						const before = batch.remembered[ result.kind ];
						if ( ! before ) {
							clearTimeout( batch.timer );
							say( '' );
						}
						decision = before ? { action: before, id: ( result.matches[ 0 ] || {} ).id } : await ask( file, result, batch.checked < batch.total );
						batch.slow = true;
						if ( decision.all ) {
							batch.remembered[ result.kind ] = decision.action;
						}
						wp.apiFetch( { path: ROUTE + 'chosen', method: 'POST', data: { choice: decision.action, kind: result.kind === 'similar' ? 'similar' : 'exact', size: file.size } } ).catch( () => {} );
					}
					if ( decision.action === 'upload' && result.sha ) {
						batch.uploading.add( result.sha );
					}
				}
			} catch ( error ) {
				window.console.error( error ); // an answer already given stands; without one the upload goes ahead
			}
			if ( decision.action === 'upload' ) {
				passed.add( file );
			} else {
				batch.kept++;
			}
			decisions.push( decision );
			attempt( () => each( file, decision ) );
		}
		return decisions;
	}

	// --- Media Library, media pop-up, Add New Media File ---

	function guardUploader( up, useExisting ) {
		if ( ! up || up.honeillMdg ) {
			return;
		}
		up.honeillMdg = true;
		// plupload queues new files a moment before it fires FilesAdded. While an earlier upload is running it would
		// start on them in that moment, before they are checked, so until then they are marked as not ready. The mark
		// goes as the event fires, not in a handler: another plugin can stop or replace those, and then still upload.
		up.bind( 'FileFiltered', ( uploader, file ) => {
			if ( file.status === plupload.QUEUED ) {
				file.status = NOT_READY;
			}
			let goOn = true;
			attempt( function () {
				const native = file.getNative();
				if ( paths.has( native ) ) {
					file.getSource().relativePath = paths.get( native );
				}
				goOn = ! needsCheck( native );
			} );
			return goOn; // other plugins hear of an image once, when it is added back: one that lists uploads would list it twice
		}, null, 1000 );
		// plupload takes such a file for a finished one, so it could call the queue complete with new files in it, and a
		// plugin that then empties the queue would lose them. That is said after FilesAdded, which always follows.
		const trigger = up.trigger;
		let complete = false;
		up.trigger = function ( name, queued ) {
			if ( name === 'UploadComplete' ) {
				complete = up.files.some( ( file ) => file.status === NOT_READY );
				if ( complete ) {
					return true;
				}
			}
			if ( name === 'FilesAdded' ) {
				queued.filter( ( file ) => file.status === NOT_READY ).forEach( ( file ) => {
					file.status = plupload.QUEUED;
				} );
			}
			const goOn = trigger.apply( this, arguments );
			if ( name === 'FilesAdded' && complete && up.state === plupload.STOPPED ) {
				up.trigger( 'UploadComplete', up.files );
			}
			return goOn;
		};
		up.bind( 'FilesAdded', function ( uploader, queued ) {
			// Another plugin may have taken a file out already: asking plupload for that one's contents is an error.
			const files = queued.filter( ( file ) => file.status !== plupload.FAILED && uploader.getFile( file.id ) );
			const natives = files.map( ( file ) => file.getNative && file.getNative() );
			if ( natives.some( ( file ) => ! file ) || ! natives.some( needsCheck ) ) {
				return undefined;
			}
			files.forEach( ( file, index ) => attempt( () => file.getSource().relativePath && paths.set( natives[ index ], file.getSource().relativePath ) ) );
			files.forEach( ( file ) => attempt( () => uploader.removeFile( file ) ) );
			review( natives, function ( file, decision ) {
				if ( decision.action === 'upload' ) {
					uploader.addFile( file );
				} else if ( decision.action === 'use' ) {
					useExisting( decision.id, file, natives.length === 1 ).catch( function () {
						say( '' ); // it has said that this one was not uploaded
						passed.add( file );
						uploader.addFile( file );
					} );
				}
			} );
			return false; // WordPress's own handlers see the files when they are added back
		}, null, 1000 );
	}

	// Both reject when the image can't be loaded in time (it was deleted while the question was open): the file is then uploaded.

	/**
	 * As if the existing image had just finished uploading: WordPress then shows and selects it. An upload field that a
	 * plugin made with the same uploader isn't in WordPress's queue: it takes the image from its own `added` or `success`.
	 */
	async function useInFrame( uploader, id, only ) {
		const attachment = wp.media.attachment( id );
		await inTime( async () => attachment.fetch() );
		attempt( function () {
			const queue = wp.Uploader.queue;
			queue.add( attachment );
			attempt( () => uploader.added( attachment ) );
			if ( queue.all( ( item ) => ! item.get( 'uploading' ) ) ) {
				queue.reset();
			}
			attempt( () => uploader.success( attachment ) );
			// The Media Library screen has nothing to select the image for, so it opens its details.
			const frame = wp.media.frame;
			if ( only && frame && wp.media.view.MediaFrame.Manage && frame instanceof wp.media.view.MediaFrame.Manage && ! frame.isModeActive( 'select' ) ) {
				frame.openEditAttachmentModal( attachment );
			}
		} );
	}

	/** Add New Media File: the existing image gets the row a finished upload gets. */
	async function useInList( id, file ) {
		await inTime( () => mediaForBlock( id ) );
		const row = { id: 'honeill-mdg-' + id + '-' + Date.now(), name: file.name };
		attempt( function () {
			fileQueued( row );
			uploadSuccess( row, String( id ) );
		} );
	}

	/** Once now, and once more when every script has run: some plugins put their own `init` in the place of this one. */
	function guardUploaders() {
		if ( ! wp.Uploader || ! wp.media ) {
			return;
		}
		const init = wp.Uploader.prototype.init;
		wp.Uploader.prototype.init = function () {
			init.apply( this, arguments );
			const settings = ( this.uploader && this.uploader.settings ) || {};
			// Other uploads made with the same tool (a plugin's own import) are left alone. WordPress's action is in every
			// one of them unless the plugin changes it, so the address counts too.
			if ( ( settings.multipart_params || {} ).action === 'upload-attachment' && /async-upload\.php(\?|$)/.test( settings.url ) ) {
				guardUploader( this.uploader, ( id, file, only ) => useInFrame( this, id, only ) );
			}
		};
	}
	guardUploaders();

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

	/** An attachment as WordPress answers an upload. An author can use someone else's but not edit it, and only an editor is given the raw text. */
	function libraryImage( id ) {
		const path = '/wp/v2/media/' + id;
		return wp.apiFetch( { path: path + '?context=edit' } ).catch( () => wp.apiFetch( { path } ) );
	}

	/** The same in the shape an upload hands to a block. */
	async function mediaForBlock( id ) {
		const item = await libraryImage( id );
		const text = ( field ) => ( field && field.raw ) || '';
		return Object.assign( {}, item, { alt: item.alt_text, caption: text( item.caption ), title: text( item.title ), url: item.source_url } );
	}

	let holds = 0;

	/**
	 * Newer versions of WordPress hold back saving while they upload, or a page could go out with an empty image. The
	 * same while a file is checked and asked about. Returns what lets go again.
	 */
	function holdSaving() {
		const editor = wp.data.dispatch( 'core/editor' );
		if ( ! editor || ! editor.lockPostSaving || ! editor.lockPostAutosaving ) {
			return () => {};
		}
		const name = 'honeill-mdg-' + ++holds;
		editor.lockPostSaving( name );
		editor.lockPostAutosaving( name );
		return function () {
			editor.unlockPostSaving( name );
			editor.unlockPostAutosaving( name );
		};
	}

	function guardMediaUpload( original ) {
		// Where the browser makes the sizes (since WordPress 7.1) each file is reported by itself; otherwise every call
		// has the whole list so far, so the existing images have to be in each. Firefox and Safari get a setting with the
		// same mark that reports whole lists.
		const detect = ( wp.uploadMedia || {} ).detectClientSideMediaSupport;
		const oneByOne = Boolean( original.__isMediaUploadInterceptor && typeof detect === 'function' && detect().supported );

		const guarded = function ( args ) {
			const files = Array.from( args.filesList || [] );
			if ( args.isTransportOnly || ( args.multiple === false && files.length > 1 ) || ! files.some( needsCheck ) ) {
				return original( args );
			}
			let letGo = () => {};
			attempt( () => ( letGo = holdSaving() ) );
			review( files ).then( async function ( decisions ) {
				const changed = args.onFileChange || ( () => {} );
				const succeeded = args.onSuccess || ( () => {} );
				const existing = [];
				const uploads = [];
				for ( let i = 0; i < files.length; i++ ) {
					const media = decisions[ i ].action === 'use' ? await inTime( () => mediaForBlock( decisions[ i ].id ) ).catch( () => null ) : null;
					if ( media ) {
						existing.push( media );
					} else if ( decisions[ i ].action === 'skip' ) {
						if ( args.onError ) {
							/* translators: %s: file name. */
							attempt( () => args.onError( sprintf( __( '%s was not uploaded.', 'honeill-media-duplicate-guard' ), files[ i ].name || __( 'Pasted image', 'honeill-media-duplicate-guard' ) ) ) );
						}
					} else {
						passed.add( files[ i ] );
						uploads.push( files[ i ] );
					}
				}

				if ( existing.length ) {
					( oneByOne ? existing.map( ( media ) => [ media ] ) : [ existing ] ).forEach( ( list ) => attempt( function () {
						changed( list );
						succeeded( list );
					} ) );
				}
				if ( uploads.length ) {
					original( Object.assign( {}, args, { filesList: uploads }, existing.length && ! oneByOne ? {
						onFileChange: ( list ) => changed( existing.concat( list ) ),
					} : {} ) );
				} else if ( existing.length && args.onBatchSuccess ) {
					args.onBatchSuccess();
				}
			} ).finally( letGo );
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

	// --- What is dropped on WordPress 7.2's media field (the featured image) ---

	/** The same drop again, with these files. */
	function dropOf( files ) {
		const dataTransfer = new window.DataTransfer();
		files.forEach( ( file ) => dataTransfer.items.add( file ) );
		return new window.DragEvent( 'drop', { bubbles: true, cancelable: true, dataTransfer } );
	}

	/**
	 * The featured image, for when its field has left the screen by the time the files are checked: a click into the text is
	 * enough. WordPress's own upload would have gone on all the same.
	 */
	function setFeaturedImage( kept, complain ) {
		const set = ( [ media ] ) => {
			if ( media && media.id ) {
				wp.data.dispatch( 'core/editor' ).editPost( { featured_media: media.id } );
			}
		};
		const upload = () => wp.mediaUtils.uploadMedia( {
			allowedTypes: [ 'image' ],
			filesList: kept.map( ( { file } ) => file ),
			multiple: false,
			onFileChange: set,
			onError: ( { message } ) => complain( message ),
		} );
		if ( kept.length > 1 || kept[ 0 ].action !== 'use' ) {
			upload();
			return;
		}
		inTime( () => libraryImage( kept[ 0 ].id ) ).then( ( media ) => set( [ media ] ), upload );
	}

	/**
	 * The field uploads it with a function of its own that no setting leads to. So the drop is held back while its files
	 * are checked, and then made again with the ones that go on. The field sends those before `dispatchEvent` returns, and
	 * until then the request for a file that an existing image is to be used for is answered with that image.
	 */
	function guardMediaField() {
		let using = null;
		wp.apiFetch.use( function ( options, next ) {
			const sent = using && options.body instanceof FormData && options.body.get( 'file' );
			const index = sent ? using.findIndex( ( { file } ) => file.name === sent.name && file.size === sent.size ) : -1;
			if ( index < 0 ) {
				return next( options );
			}
			const [ { id } ] = using.splice( index, 1 );
			return inTime( () => libraryImage( id ) ).catch( () => next( options ) );
		} );

		const editedNow = () => ( ( wp.data.select( 'core/editor' ) || {} ).getCurrentPostId || ( () => 0 ) )();

		document.addEventListener( 'drop', function ( event ) {
			const target = event.target;
			const files = Array.from( ( event.dataTransfer || {} ).files || [] );
			if ( using || ! target.closest || ! target.closest( '.media-edit__picker-button' ) || ! files.some( needsCheck ) ) {
				return;
			}
			// Before the drop is stopped: in a browser that can't make one with files in it, this one goes on as ever.
			if ( ( ( dropOf( files ).dataTransfer || {} ).files || [] ).length !== files.length ) {
				return;
			}
			const field = target.closest( '[data-field-id]' );
			const post = editedNow();
			event.preventDefault();
			event.stopImmediatePropagation();
			let letGo = () => {};
			attempt( () => ( letGo = holdSaving() ) );
			review( files ).then( function ( decisions ) {
				const kept = files.map( ( file, index ) => Object.assign( { file }, decisions[ index ] ) ).filter( ( { action } ) => action !== 'skip' );
				if ( ! kept.length ) {
					return;
				}
				let taken = false;
				using = kept.filter( ( { action } ) => action === 'use' );
				attempt( () => ( taken = target.isConnected && ! target.dispatchEvent( dropOf( kept.map( ( { file } ) => file ) ) ) ) );
				using = null;
				if ( taken ) {
					return;
				}
				const complain = ( message ) => wp.data.dispatch( 'core/notices' ).createErrorNotice( message, { type: 'snackbar' } );
				if ( post && post === editedNow() && field && field.dataset.fieldId === 'featured_media' ) {
					setFeaturedImage( kept, complain );
				} else {
					/* translators: %s: file name. */
					complain( sprintf( __( '%s was not uploaded, because the place it was dropped on is no longer on the screen. Drop it there again.', 'honeill-media-duplicate-guard' ), kept[ 0 ].file.name ) );
				}
			} ).finally( letGo );
		}, true );
	}
	attempt( guardMediaField );

	function allLoaded() {
		guardUploaders();
		watchEditor();
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', allLoaded );
	} else {
		allLoaded();
	}

	window.honeillMdg = { review };
} )( window.wp );
