/**
 * What assets/guard.js does when something goes wrong, with stand-ins for WordPress, its uploader and the page:
 * every file still goes back to WordPress once. The questions themselves need a real browser (docs/architecture.md,
 * "Testing"). Run with `node tests/guard.test.js`; `php tests/run.php` runs it when Node is installed.
 */
const { readFileSync } = require( 'node:fs' );
const code = readFileSync( require( 'node:path' ).join( __dirname, '..', 'assets', 'guard.js' ), 'utf8' );

const STOPPED = 1;
const QUEUED = 1;
const UPLOADING = 2;
const FAILED = 4;
const never = () => new Promise( () => {} );
const image = ( name ) => new File( [ 'the bytes of ' + name ], name, { type: 'image/png' } );
const text = ( name ) => new File( [ 'the bytes of ' + name ], name, { type: 'text/plain' } );
/** What the promise comes to, or 'nothing after 10 seconds': a file held back for ever fails its check, not the run. */
const soon = ( promise ) => Promise.race( [ promise, new Promise( ( resolve ) => setTimeout( resolve, 10000, 'nothing after 10 seconds' ) ) ] );

/** One element for everything: a dialog answers its own question with `page.answer` as soon as it is shown, `page.ticked` or not. */
function element( page ) {
	const heard = {};
	return {
		setAttribute() {},
		append() {},
		remove() {},
		focus() {},
		checked: page.ticked,
		addEventListener: ( name, run ) => ( heard[ name ] = run ),
		querySelector: () => null,
		showModal() {
			page.asked++;
			if ( ! page.answer ) {
				throw new Error( 'The dialog can\'t be shown.' );
			}
			if ( page.answer === 'escape' ) {
				heard.close();
				return;
			}
			heard.click( { target: { closest: () => ( { dataset: { action: page.answer } } ) } } );
		},
		close: () => heard.close(),
	};
}

/**
 * Loads the script into a page. `site( path )` answers its requests. With `quick`, its clock runs 100 times as fast,
 * so its 15 seconds are over in 0.15.
 */
function load( { site = () => Promise.resolve( { kind: 'none', matches: [] } ), answer, ticked, quick, media, open, attachment, supported, early } = {} ) {
	const page = { answer, ticked, asked: 0, errors: 0, rows: [], told: [], locks: new Set(), notices: [], post: 5 };
	const lock = ( kind ) => ( name ) => page.locks.add( kind + name );
	const unlock = ( kind ) => ( name ) => page.locks.delete( kind + name );
	let settings = { mediaUpload: media };
	const wp = {
		apiFetch: Object.assign( ( request ) => site( request.path.split( '/' ).pop().split( '?' )[ 0 ], request ), { use: ( run ) => ( page.requested = run ) } ),
		i18n: { __: ( words ) => words, _n: ( one, many, n ) => ( n === 1 ? one : many ), sprintf: ( words ) => words },
		Uploader: function () {},
		media: { attachment: () => ( { fetch: attachment } ), view: { MediaFrame: {} } },
		uploadMedia: { detectClientSideMediaSupport: () => ( { supported } ) },
		data: {
			select: () => ( { getSettings: () => settings, getCurrentPostId: () => page.post } ),
			dispatch: () => ( { editPost: ( { featured_media: id } ) => ( page.featured = id ), createErrorNotice: ( words ) => page.notices.push( words ), updateSettings: ( changed ) => ( settings = changed ), lockPostSaving: lock( 'save' ), unlockPostSaving: unlock( 'save' ), lockPostAutosaving: lock( 'autosave' ), unlockPostAutosaving: unlock( 'autosave' ) } ),
			subscribe() {},
		},
		// WordPress says what became of one file, and stops at more than one for a field that takes one.
		mediaUtils: { uploadMedia: ( { filesList, multiple, onFileChange, onError } ) => ( filesList.length > 1 && ! multiple ? onError( { message: 'one' } ) : onFileChange( [ { url: 'blob:' } ] ) || onFileChange( [ { id: 'new ' + filesList[ 0 ].name } ] ) ) },
	};
	wp.Uploader.prototype.init = function () {};
	wp.Uploader.queue = { add() {}, all: () => true, reset() {} };
	const window = {
		wp,
		HTMLDialogElement: true,
		crypto: globalThis.crypto,
		createImageBitmap: open || ( () => Promise.reject( new Error( 'This browser can\'t open it.' ) ) ),
		console: { error: () => page.errors++ },
		DataTransfer: function () {
			this.files = [];
			this.items = { add: ( file ) => this.files.push( file ) };
		},
		DragEvent: function ( name, about ) {
			Object.assign( this, about );
		},
	};
	const document = { readyState: early ? 'loading' : 'complete', addEventListener: ( name, run ) => ( page[ name === 'drop' ? 'drop' : 'ready' ] = run ), documentElement: {}, body: element( page ), createElement: () => element( page ) };
	const clock = ( run, wait ) => setTimeout( run, quick ? wait / 100 : wait );
	const mediaNew = {};
	new Function( 'window', 'document', 'plupload', 'setTimeout', 'wpUploaderInit', 'fileQueued', 'uploadSuccess', code )( window, document, { STOPPED, QUEUED, FAILED }, clock, mediaNew, ( row ) => page.rows.push( row.name ), () => {} );
	page.review = window.honeillMdg.review;
	page.mediaUpload = settings.mediaUpload;
	page.wpUploader = wp.Uploader;
	page.guard = function ( uploader ) {
		const instance = new wp.Uploader();
		instance.uploader = uploader;
		instance.added = () => page.told.push( 'added' );
		instance.success = () => page.told.push( 'success' );
		instance.init();
		return uploader;
	};
	page.guardList = ( uploader ) => mediaNew.init.PostInit( uploader );
	return page;
}

/**
 * As much of plupload as the script meets. `sent` is every upload it started; one it is made to stop has reached the
 * site all the same. `busy` makes an earlier upload end between a file joining the queue and FilesAdded: with nothing
 * more to send, plupload then calls the queue complete.
 */
function plupload( { busy, fails } = {} ) {
	let heard = [];
	const queue = [];
	const next = function () {
		const file = queue.find( ( one ) => one.status === QUEUED );
		if ( file ) {
			file.status = UPLOADING;
			up.sent.push( file.getNative().name );
		} else if ( queue.every( ( one ) => one.status !== UPLOADING ) ) {
			up.trigger( 'UploadComplete', queue );
		}
	};
	const up = {
		state: STOPPED,
		files: queue,
		sent: [],
		seen: 0,
		paths: [],
		settings: { url: '/wp-admin/async-upload.php', multipart_params: { action: 'upload-attachment' } },
		bind: ( name, run, scope, priority = 0 ) => heard.push( { name, run, priority } ),
		unbind: ( name ) => ( heard = heard.filter( ( one ) => one.name !== name ) ),
		getFile: ( id ) => queue.find( ( one ) => one.id === id ),
		start: () => queue.forEach( next ),
		trigger: ( name, about ) => heard.filter( ( one ) => one.name === name ).sort( ( a, b ) => b.priority - a.priority ).every( ( one ) => one.run( up, about ) !== false ),
		addFile( files ) {
			const added = [].concat( files ).map( function ( native ) {
				const source = { relativePath: native.droppedFrom || '' };
				delete native.droppedFrom; // plupload has it from the drop, never from the file itself
				const file = { id: {}, status: QUEUED, getNative: () => native, getSource: () => source };
				queue.push( file );
				up.trigger( 'FileFiltered', file );
				return file;
			} );
			if ( busy ) {
				next();
			}
			try {
				up.trigger( 'FilesAdded', added );
			} catch ( error ) {
				// plupload fires this from a timer, so an error ends in the browser's console and nowhere else.
			}
		},
		removeFile( file ) {
			queue.splice( queue.indexOf( file ), 1 );
			file.getNative = () => null.getSource(); // plupload's own fails like this once a file is out of its queue
			if ( file.status === UPLOADING ) {
				next();
			}
			if ( fails ) {
				throw new Error( 'Another plugin\'s FilesRemoved handler failed.' );
			}
		},
	};
	// WordPress's own handler starts the upload. This is where 7.2 has it: the Guard has to come before.
	up.bind( 'FilesAdded', ( uploader, files ) => files.forEach( ( file ) => ++up.seen && up.paths.push( file.getSource().relativePath ) && next() ), null, 100 );
	return up;
}

let failures = 0;
function check( name, actual, expected ) {
	const ok = JSON.stringify( actual ) === JSON.stringify( expected );
	console.log( ( ok ? 'ok   ' : 'FAIL ' ) + name + ( ok ? '' : '\n     expected ' + JSON.stringify( expected ) + '\n     actual   ' + JSON.stringify( actual ) ) );
	failures += ok ? 0 : 1;
}

/** Gives the page one upload of these files, waits until all of them have been decided, and returns what went back. */
async function handedBack( page, files, fails = () => false ) {
	const back = [];
	const done = await soon( page.review( files, function ( file, decision ) {
		back.push( file.name + ': ' + decision.action );
		if ( fails( file ) ) {
			throw new Error( 'It could not be handed back.' );
		}
	} ).then( () => '', ( error ) => error.message ) );
	return done ? [ done ].concat( back ) : back;
}

/** Hands an uploader these files and waits until the script has dealt with them. */
async function uploaded( page, uploader, files ) {
	page.guard( uploader ).addFile( files );
	await soon( page.review( [] ) );
	return uploader.sent;
}

/** Gives the block editor's upload these files and returns what reached WordPress, and what the block was told. */
async function dropped( page, original, files, block = {} ) {
	page.mediaUpload( Object.assign( { filesList: files }, block ) );
	return soon( original.called.then( ( args ) => args.filesList.map( ( file ) => file.name ) ) );
}
function mediaUpload() {
	let called;
	const original = ( args ) => called( args );
	original.called = new Promise( ( resolve ) => ( called = resolve ) );
	return original;
}

/**
 * Drops files on WordPress 7.2's media field and returns what the field sent to the site and what it got for the others.
 * It sends every file before the drop is over, each in a request of its own. One that is `gone` has left the screen
 * by the time the files are checked.
 */
async function onField( page, files, { gone, id = 'featured_media' } = {} ) {
	const sent = [];
	const got = [];
	let held = 0;
	const drop = ( dataTransfer ) => ( { dataTransfer, target: field, preventDefault: () => held++, stopImmediatePropagation() {} } );
	const field = {
		isConnected: ! gone,
		dataset: { fieldId: id },
		closest: () => field,
		dispatchEvent( { dataTransfer } ) {
			page.drop( drop( dataTransfer ) ); // the browser tells the script about this one too
			dataTransfer.files.forEach( function ( file ) {
				const body = new FormData();
				body.append( 'file', file, file.name );
				Promise.resolve( page.requested( { body }, ( options ) => sent.push( options.body.get( 'file' ).name ) && 'new' ) ).then( ( answer ) => got.push( answer.id || answer ) );
			} );
			return false; // as when a handler has taken it
		},
	};
	page.drop( drop( { files } ) );
	await soon( page.review( [] ) );
	await new Promise( ( resolve ) => setTimeout( resolve, 300 ) );
	return [ sent, got, held ];
}

// The browser logs a promise nobody was waiting for; Node would stop the run. A run that never gets to its last line has failed.
process.on( 'unhandledRejection', () => {} );
process.exitCode = 1;

( async function () {
	const two = [ image( 'a.png' ), image( 'b.png' ) ];
	const goAhead = [ 'a.png: upload', 'b.png: upload' ];

	const unreadable = image( 'a.png' );
	unreadable.arrayBuffer = never;
	const page = load( { quick: true } );
	check( 'limit: an image that never finishes being read goes ahead, and so does the next upload', ( await Promise.all( [ handedBack( page, [ unreadable ] ), handedBack( page, [ two[ 1 ] ] ) ] ) ).flat(), goAhead );
	check( 'limit: so does one that never finishes being opened, and the next in the same upload', await handedBack( load( { quick: true, open: never } ), two ), goAhead );
	check( 'limit: and one the site never answers about, even when the request can\'t be stopped', await handedBack( load( { quick: true, site: never } ), two ), goAhead );
	const slow = load( { quick: true, answer: 'skip', site: () => new Promise( ( resolve ) => setTimeout( resolve, 400, { kind: 'exact', matches: [] } ) ) } );
	const back = await handedBack( slow, two );
	await new Promise( ( resolve ) => setTimeout( resolve, 600 ) );
	check( 'limit: an answer that comes too late asks nothing', [ back, slow.asked ], [ goAhead, 0 ] );
	const requests = [];
	const silent = load( { quick: true, site: ( path, request ) => requests.push( request ) && never() } );
	check( 'limit: once a check has run out of time its request is stopped, and the rest of the upload doesn\'t wait as well', [ await handedBack( silent, [ ...two, image( 'c.png' ) ] ), requests.length, requests[ 0 ].signal?.aborted ], [ [ ...goAhead, 'c.png: upload' ], 1, true ] );

	const three = [ image( 'a.png' ), text( 'b.txt' ), image( 'c.png' ) ];
	check( 'errors: a file that can\'t be handed back doesn\'t stop the others, and none goes back twice', await handedBack( load(), three, ( file ) => file.name === 'a.png' ), [ 'a.png: upload', 'b.txt: upload', 'c.png: upload' ] );
	const found = ( path ) => Promise.resolve( path === 'check' ? { kind: 'exact', matches: [ { id: 7, name: 'a.png' } ] } : {} );
	check( 'errors: a question that can\'t be shown lets the upload go ahead', await handedBack( load( { site: found } ), three ), [ 'a.png: upload', 'b.txt: upload', 'c.png: upload' ] );
	const uncounted = ( path ) => {
		if ( path === 'chosen' ) {
			throw new Error( 'Another plugin\'s apiFetch middleware failed.' );
		}
		return found( path );
	};
	check( 'errors: an answer stands when it can\'t be counted', await handedBack( load( { site: uncounted, answer: 'skip' } ), three ), [ 'a.png: skip', 'b.txt: upload', 'c.png: skip' ] );

	for ( const [ what, how, asked ] of [ [ 'an answer goes for the others when that is ticked', 'skip', 1 ], [ 'Escape goes for one file, whatever is ticked', 'escape', 2 ] ] ) {
		const page = load( { site: found, answer: how, ticked: true } );
		check( `question: ${ what }`, [ await handedBack( page, three ), page.asked ], [ [ 'a.png: skip', 'b.txt: upload', 'c.png: skip' ], asked ] );
	}

	const kinds = [ 'exact', 'similar', 'exact', 'similar' ];
	const mixed = load( { answer: 'skip', ticked: true, site: ( path ) => Promise.resolve( path === 'check' ? { kind: kinds.shift(), matches: [ { id: 7, name: 'a.png' } ] } : {} ) } );
	check( 'question: an answer for the rest of the exact copies doesn\'t go for the look-alikes', [ ( await handedBack( mixed, [ ...two, image( 'c.png' ), image( 'd.png' ) ] ) ).length, mixed.asked ], [ 4, 2 ] );

	// The block editor uploads each image of a gallery by itself.
	const together = ( page, files ) => Promise.all( files.map( ( file ) => handedBack( page, [ file ] ) ) ).then( ( back ) => back.flat() );
	const gallery = load( { site: found, answer: 'skip', ticked: true } );
	check( 'batch: an answer for the rest goes for uploads that arrive together', [ await together( gallery, [ ...two, image( 'c.png' ) ] ), gallery.asked ], [ [ 'a.png: skip', 'b.png: skip', 'c.png: skip' ], 1 ] );
	check( 'batch: and for none that comes after them', [ await handedBack( gallery, [ image( 'd.png' ) ] ), gallery.asked ], [ [ 'd.png: skip' ], 2 ] );
	const twin = new File( [ image( 'a.png' ) ], 'twin.png', { type: 'image/png' } );
	const twins = load( { answer: 'skip' } );
	check( 'batch: the same file in two uploads that arrive together is asked about', [ await together( twins, [ image( 'a.png' ), twin ] ), twins.asked ], [ [ 'a.png: upload', 'twin.png: skip' ], 1 ] );
	let answered = 0;
	const refused = load( { answer: 'skip', site: ( path ) => ( path === 'check' && answered++ ? Promise.reject( new Error( 'The site has gone away.' ) ) : found( path ) ) } );
	check( 'batch: a file that wasn\'t uploaded isn\'t taken for one on its way', [ await together( refused, [ image( 'a.png' ), twin ] ), refused.asked ], [ [ 'a.png: skip', 'twin.png: upload' ], 1 ] );
	const waits = [];
	const mute = load( { quick: true, site: ( path, request ) => waits.push( request ) && never() } );
	check( 'batch: when the site doesn\'t answer, only the first of them waits for it', [ await together( mute, [ ...two, image( 'c.png' ) ] ), waits.length ], [ [ ...goAhead, 'c.png: upload' ], 1 ] );

	const names = [ 'a.png', 'b.txt', 'c.png' ];
	const once = plupload();
	check( 'uploader: every file of an upload is sent once, and WordPress sees it once', [ await uploaded( load(), once, three ), once.seen ], [ names, 3 ] );
	check( 'uploader: also when a handler fails as they are taken out of the queue', await uploaded( load(), plupload( { fails: true } ), [ image( 'a.png' ), text( 'b.txt' ), image( 'c.png' ) ] ), names );
	check( 'uploader: a busy uploader doesn\'t start on a file before it has been checked', await uploaded( load(), plupload( { busy: true } ), [ image( 'a.png' ), text( 'b.txt' ), image( 'c.png' ) ] ), names );

	const emptied = plupload( { busy: true } );
	let complete = 0;
	emptied.bind( 'UploadComplete', ( up ) => ++complete && [ ...up.files ].forEach( up.removeFile ) );
	check( 'another plugin: one that empties the queue once it is complete doesn\'t empty new files out with it', [ await uploaded( load( { answer: 'skip', site: found } ), emptied, [ image( 'a.png' ), text( 'b.txt' ) ] ), complete > 0 ], [ [ 'b.txt' ], true ] );

	const holiday = [ Object.assign( image( 'a.png' ), { droppedFrom: '/Holiday/beach/a.png' } ), image( 'b.png' ) ];
	const folder = plupload();
	await uploaded( load(), folder, holiday );
	check( 'another plugin: it still sees which folder a file was dropped with', folder.paths, [ '/Holiday/beach/a.png', '' ] );
	const lister = plupload();
	const listed = [];
	lister.bind( 'FileFiltered', ( up, file ) => {
		listed.push( file.getNative().name );
	} );
	await uploaded( load( { answer: 'skip', site: ( path ) => ( path === 'check' && listed.length ? found( path ) : Promise.resolve( { kind: 'none', matches: [] } ) ) } ), lister, [ image( 'a.png' ), image( 'b.png' ) ] );
	check( 'another plugin: it hears of each image once, and not of one that isn\'t uploaded', [ lister.sent, listed ], [ [ 'a.png' ], [ 'a.png' ] ] );
	const early = load( { early: true, site: found, answer: 'skip' } );
	early.wpUploader.prototype.init = function () {};
	early.ready();
	check( 'another plugin: files are checked when it puts its own init in the place of the Guard\'s', [ await uploaded( early, plupload(), [ image( 'a.png' ) ] ), early.asked ], [ [], 1 ] );

	const files = () => [ image( 'a.png' ), image( 'b.png' ) ];
	const another = async function ( change ) {
		const page = load();
		const uploader = page.guard( plupload() );
		change( uploader );
		uploader.addFile( files() );
		await soon( page.review( [] ) );
		return uploader.sent;
	};
	check( 'another plugin: a file it takes out of the queue doesn\'t stop the others', await another( ( uploader ) => uploader.bind( 'FileFiltered', ( up, file ) => file.getNative().name === 'a.png' && up.removeFile( file ) ) ), [ 'b.png' ] );
	check( 'another plugin: files are uploaded when it replaces WordPress\'s handler, and the Guard\'s with it', await another( function ( uploader ) {
		uploader.unbind( 'FilesAdded' );
		uploader.bind( 'FilesAdded', () => uploader.start() );
	} ), [ 'a.png', 'b.png' ] );
	const refusing = plupload();
	refusing.bind( 'FileFiltered', ( up, file ) => {
		file.status = file.getNative().name === 'a.png' ? FAILED : file.status;
	} );
	check( 'another plugin: a file it has refused stays refused', await uploaded( load(), refusing, files() ), [ 'b.png' ] );

	// jQuery's own promise, as far as the script uses it.
	const request = ( promise ) => Object.assign( promise, { done: ( run ) => promise.then( run, () => {} ) } );
	for ( const [ what, answer ] of [ [ 'has gone', () => Promise.reject( new Error( 'Not found.' ) ) ], [ 'never arrives', never ] ] ) {
		for ( const [ where, guard ] of [ [ 'pop-up', 'guard' ], [ 'Add New Media File', 'guardList' ] ] ) {
			const page = load( { quick: true, answer: 'use', attachment: () => request( answer() ), site: ( path ) => ( path === '7' ? answer() : found( path ) ) } );
			const uploader = plupload();
			page[ guard ]( uploader );
			uploader.addFile( [ image( 'a.png' ) ] );
			await new Promise( ( resolve ) => setTimeout( resolve, 500 ) );
			check( `${ where }: when the existing image ${ what }, the file is uploaded, once and without asking again`, [ uploader.sent, page.asked, page.rows ], [ [ 'a.png' ], 1, [] ] );
		}
	}
	const field = load( { answer: 'use', site: found, attachment: () => request( Promise.resolve() ) } );
	const own = field.guard( plupload() );
	own.addFile( [ image( 'a.png' ) ] );
	await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
	check( 'pop-up: the existing image goes to the uploader\'s own callbacks, for a plugin\'s upload field, and nothing is uploaded', [ own.sent, field.told ], [ [], [ 'added', 'success' ] ] );
	const elsewhere = load( { answer: 'skip', site: found } );
	const importer = plupload();
	importer.settings.url = '/wp-admin/admin-ajax.php?action=import';
	check( 'another plugin: files it sends to an address of its own are left alone', [ await uploaded( elsewhere, importer, files() ), elsewhere.asked ], [ [ 'a.png', 'b.png' ], 0 ] );
	const kept = load( { answer: 'use', site: found } );
	const list = plupload();
	kept.guardList( list );
	list.addFile( [ image( 'a.png' ) ] );
	await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
	check( 'Add New Media File: an existing image that is there gets its row, and nothing is uploaded', [ list.sent, kept.rows ], [ [], [ 'a.png' ] ] );

	const first = ( path, request ) => ( path === 'check' && request.body.get( 'size' ) === String( image( 'a.png' ).size ) && ! first.done ? ( first.done = true, found( path ) ) : Promise.resolve( { kind: 'none', matches: [] } ) );
	let original = mediaUpload();
	check( 'editor: an existing image whose details never arrive is uploaded, and so are the others', await dropped( load( { quick: true, media: original, answer: 'use', site: ( path, request ) => ( path === '7' ? never() : first( path, request ) ) } ), original, files() ), [ 'a.png', 'b.png' ] );
	first.done = false;
	original = mediaUpload();
	check( 'editor: a block that fails on one image still gets the others', await dropped( load( { media: original, answer: 'skip', site: first } ), original, files(), { onError() {
		throw new Error( 'The block failed.' );
	} } ), [ 'b.png' ] );
	first.done = false;
	original = Object.assign( mediaUpload(), { __isMediaUploadInterceptor: true } );
	check( 'editor: also when it fails on the existing image', await dropped( load( { media: original, answer: 'use', site: ( path, request ) => ( path === '7' ? Promise.resolve( { id: 7 } ) : first( path, request ) ) } ), original, files(), { onFileChange() {
		throw new Error( 'The block failed.' );
	} } ), [ 'b.png' ] );

	first.done = false;
	check( 'media field: the existing image is the answer for its file, and the others are sent once', await onField( load( { answer: 'use', site: ( path, request ) => ( path === '7' ? Promise.resolve( { id: 7 } ) : first( path, request ) ) } ), [ ...files(), text( 'c.txt' ) ] ), [ [ 'b.png', 'c.txt' ], [ 'new', 'new', 7 ], 1 ] );
	first.done = false;
	check( 'media field: when it never arrives the file is sent after all', await onField( load( { quick: true, answer: 'use', site: ( path, request ) => ( path === '7' ? never() : first( path, request ) ) } ), files() ), [ [ 'b.png', 'a.png' ], [ 'new', 'new' ], 1 ] );
	check( 'media field: so is one the site never answers about, without a question', await onField( load( { quick: true, site: never } ), files() ), [ [ 'a.png', 'b.png' ], [ 'new', 'new' ], 1 ] );
	check( 'media field: with nothing left to send the drop isn\'t made again', await onField( load( { answer: 'skip', site: found } ), files() ), [ [], [], 1 ] );
	check( 'media field: a drop without an image is left alone', await onField( load( { site: found } ), [ text( 'c.txt' ) ] ), [ [], [], 0 ] );
	const featured = async function ( options, dropped, about ) {
		first.done = false;
		const page = load( options );
		const [ sent ] = await onField( page, dropped, { gone: true, ...about } );
		return [ sent.length, page.featured, page.notices.length ];
	};
	const library = ( path, request ) => ( path === '7' ? Promise.resolve( { id: 7 } ) : first( path, request ) );
	check( 'media field: when it has left the screen by then, the image becomes the featured image all the same', [ await featured( { site: found, answer: 'upload' }, [ image( 'a.png' ) ] ), await featured( { site: library, answer: 'use' }, [ image( 'a.png' ) ] ) ], [ [ 0, 'new a.png', 0 ], [ 0, 7, 0 ] ] );
	check( 'media field: also when the existing image has gone', await featured( { site: ( path, request ) => ( path === '7' ? Promise.reject( new Error( 'Gone.' ) ) : first( path, request ) ), answer: 'use' }, [ image( 'a.png' ) ] ), [ 0, 'new a.png', 0 ] );
	check( 'media field: two files for the one place are refused as WordPress refuses them', await featured( { site: library, answer: 'upload' }, files() ), [ 0, undefined, 1 ] );
	check( 'media field: for another field that has gone, or another post, it is said that nothing was uploaded', [ await featured( { site: library, answer: 'use' }, [ image( 'a.png' ) ], { id: 'cover' } ), await featured( { site: ( path, request ) => library( path, request ), answer: 'use' }, [ image( 'a.png' ) ], { id: '' } ) ], [ [ 0, undefined, 1 ], [ 0, undefined, 1 ] ] );
	const moved = load( { site: library, answer: 'use' } );
	first.done = false;
	const onItsWay = onField( moved, [ image( 'a.png' ) ], { gone: true } );
	moved.post = 6;
	await onItsWay;
	check( 'media field: nor does it go to a post that was opened since', [ moved.featured, moved.notices.length ], [ undefined, 1 ] );
	const uploading = load( { site: found } );
	const unasked = new FormData();
	unasked.append( 'file', image( 'a.png' ) );
	check( 'media field: requests from anywhere else go on as they are', [ uploading.requested( { body: unasked }, () => 'sent' ), uploading.requested( { path: '/wp/v2/types' }, () => 'sent' ), uploading.asked ], [ 'sent', 'sent', 0 ] );

	// What a block is told when it gets three images at once, the first of them from the library, on each of WordPress's routes.
	for ( const [ where, mark, supported, reports, expected ] of [
		[ 'where the browser makes the sizes', true, true, [ [ 1 ], [ 2 ] ], [ [ 7 ], [ 1 ], [ 2 ] ] ],
		[ 'in Firefox and Safari since WordPress 7.1', true, false, [ [ 1 ], [ 1, 2 ] ], [ [ 7 ], [ 7, 1 ], [ 7, 1, 2 ] ] ],
		[ 'before that and without https', false, false, [ [ 1 ], [ 1, 2 ] ], [ [ 7 ], [ 7, 1 ], [ 7, 1, 2 ] ] ],
		[ 'when WordPress refuses the other two', false, false, [], [ [ 7 ] ] ],
	] ) {
		first.done = false;
		original = Object.assign( mediaUpload(), mark ? { __isMediaUploadInterceptor: true } : {} );
		const told = [];
		load( { media: original, answer: 'use', supported, site: ( path, request ) => ( path === '7' ? Promise.resolve( { id: 7 } ) : first( path, request ) ) } )
			.mediaUpload( { filesList: [ ...files(), image( 'c.png' ) ], onFileChange: ( all ) => told.push( all.map( ( { id } ) => id ) ) } );
		const { onFileChange } = await soon( original.called );
		reports.forEach( ( ids ) => onFileChange( ids.map( ( id ) => ( { id } ) ) ) );
		check( `editor: a block keeps the existing image among the others, ${ where }`, told, expected );
	}

	for ( const [ what, upload ] of [ [ 'handed on', () => {} ], [ 'refused with an error', () => {
		throw new Error( 'WordPress failed.' );
	} ] ] ) {
		const editing = load( { media: upload } );
		editing.mediaUpload( { filesList: files() } );
		const during = editing.locks.size;
		await soon( editing.review( [] ) );
		await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
		check( `editor: saving is held back while files are checked, and not once they are ${ what }`, [ during, editing.locks.size ], [ 2, 0 ] );
	}

	process.exit( failures ? 1 : 0 );
} )();
