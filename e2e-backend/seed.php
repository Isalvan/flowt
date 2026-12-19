// Cuentas y aplicaciones para las pruebas E2E contra el backend real (base de datos desechable).
use Illuminate\Support\Facades\Hash;
use Platform\Applications\Models\Application;
use Platform\Identity\Models\User;

foreach (['flowt' => 'Flowt', 'zenith' => 'Zenith Fit'] as $key => $name) {
    Application::query()->updateOrCreate(['key' => $key], ['name' => $name, 'status' => 'active', 'availability' => 'everyone']);
}
$count = (int) (getenv('E2E_USERS') ?: 6);
for ($i = 1; $i <= $count; $i++) {
    $user = User::query()->updateOrCreate(
        ['email' => "e2e{$i}@example.test"],
        ['name' => "E2E {$i}", 'password' => Hash::make('e2e-password-'.$i), 'status' => 'active'],
    );
    $user->forceFill(['email_verified_at' => now()])->save();
}
echo "E2E: {$count} cuentas y 2 aplicaciones\n";
