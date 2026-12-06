<?php

use App\Models\User;
use Illuminate\Http\UploadedFile;

/** A 40x20 JPEG, red on the left and blue on the right, tagged with an EXIF orientation. */
function sidewaysPhoto(int $orientation): UploadedFile
{
    $image = imagecreatetruecolor(40, 20);
    imagefilledrectangle($image, 0, 0, 19, 19, imagecolorallocate($image, 255, 0, 0));
    imagefilledrectangle($image, 20, 0, 39, 19, imagecolorallocate($image, 0, 0, 255));
    ob_start();
    imagejpeg($image, null, 95);
    $jpeg = ob_get_clean();

    // Little-endian TIFF with one IFD entry: Orientation (0x0112), SHORT, 1 value.
    $tiff = "II*\0" . pack('V', 8) . pack('v', 1) . pack('vvVvv', 0x0112, 3, 1, $orientation, 0) . pack('V', 0);
    $app1 = "Exif\0\0" . $tiff;
    $jpeg = substr($jpeg, 0, 2) . "\xFF\xE1" . pack('n', strlen($app1) + 2) . $app1 . substr($jpeg, 2);

    $path = tempnam(sys_get_temp_dir(), 'avatar') . '.jpg';
    file_put_contents($path, $jpeg);

    return new UploadedFile($path, 'photo.jpg', 'image/jpeg', null, true);
}

function savedAvatar(User $user): GdImage
{
    return imagecreatefromstring(base64_decode($user->avatar_data));
}

function isRed(GdImage $image, int $x, int $y): bool
{
    $rgb = imagecolorat($image, $x, $y);
    return (($rgb >> 16) & 0xFF) > 200 && ($rgb & 0xFF) < 60;
}

it('turns a photo the camera saved sideways upright', function () {
    $user = new User();
    $user->storeAvatarImage(sidewaysPhoto(6));
    $saved = savedAvatar($user);

    // Orientation 6 means the photo must be turned 90 degrees clockwise: the left side ends up on top.
    expect([imagesx($saved), imagesy($saved)])->toBe([20, 40])
        ->and(isRed($saved, 10, 5))->toBeTrue()
        ->and(isRed($saved, 10, 35))->toBeFalse();
});

it('leaves a photo without a turn as it is', function () {
    $user = new User();
    $user->storeAvatarImage(sidewaysPhoto(1));
    $saved = savedAvatar($user);

    expect([imagesx($saved), imagesy($saved)])->toBe([40, 20])
        ->and(isRed($saved, 5, 10))->toBeTrue()
        ->and(isRed($saved, 35, 10))->toBeFalse();
});
